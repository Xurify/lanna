import { checkCases, type FormLookup } from "./case-check.ts";
import { foldDiacritics } from "./language.ts";
import { checkText } from "./language-check.ts";
import { isUnitId, type UnitId } from "./lesson.ts";
import type { SlovakLookup } from "./slovak-check.ts";
import { guideForCase, guideForRule } from "./slip-guides.ts";

export type WritingSlipKind = "rule" | "case" | "spelling" | "unsure" | "mixup";
export type HelpStepId = "question" | "rule" | "form";

export interface SlipHelp {
	id: HelpStepId;
	text: string;
}

export interface WritingSlip {
	id: string;
	kind: WritingSlipKind;
	rule: string;
	focus: string;
	start: number;
	end: number;
	found: string;
	help: SlipHelp[];
	expected?: string;
	unit?: UnitId;
	slug?: string;
}

export interface WritingLexicon extends FormLookup {
	isKnownForm(word: string): boolean;
	isName(word: string): boolean;
	accentTwins(word: string): string[];
	nearTwins(word: string): string[];
}

export interface WritingMixup {
	words: [string, string];
	forms: [ReadonlySet<string>, ReadonlySet<string>];
}

export interface WritingCheckInput {
	language: string;
	lexicon?: WritingLexicon;
	slovak?: SlovakLookup;
	mixups?: readonly WritingMixup[];
	gloss?: (word: string) => string | undefined;
}

export const HELP_COST: Readonly<Record<HelpStepId, number>> = { question: 2, rule: 2, form: 3 };
export const SLIP_XP = 8;
const WORDS_PER_XP = 2;
const TEXT_XP_CAP = 30;
const NEAR_MIN_LENGTH = 5;
const NEAR_SHOWN = 3;

const WORD = /[\p{L}\p{M}]+/gu;

interface Token {
	text: string;
	lower: string;
	start: number;
	end: number;
	opensSentence: boolean;
}

function tokensOf(text: string): Token[] {
	const out: Token[] = [];
	for (const match of text.matchAll(WORD)) {
		const previous = out.at(-1);
		out.push({
			text: match[0],
			lower: match[0].toLowerCase(),
			start: match.index,
			end: match.index + match[0].length,
			opensSentence: !previous || /[.!?…\n:„“"«]/u.test(text.slice(previous.end, match.index)),
		});
	}
	return out;
}

export function wordCount(text: string): number {
	return [...text.matchAll(WORD)].length;
}

function spanOf(
	tokens: readonly Token[],
	found: string,
	taken: ReadonlySet<number>,
): { start: number; end: number } | null {
	const wanted = [...found.toLowerCase().matchAll(WORD)].map((match) => match[0]);
	if (!wanted.length) return null;
	const wholeWord = wanted.length > 1 || [...found].length > 1;
	for (let i = 0; i < tokens.length; i++) {
		if (taken.has(tokens[i]!.start)) continue;
		if (!wholeWord) {
			if (tokens[i]!.text.includes(found)) return { start: tokens[i]!.start, end: tokens[i]!.end };
			continue;
		}
		if (tokens[i]!.lower !== wanted[0]) continue;
		let at = i;
		const reached = wanted.slice(1).every((word) => {
			const next = tokens.findIndex((token, k) => k > at && k <= at + 3 && token.lower === word);
			if (next < 0) return false;
			at = next;
			return true;
		});
		if (reached) return { start: tokens[i]!.start, end: tokens[at]!.end };
	}
	return null;
}

const quoted = (word: string) => `“${word}”`;

function unitOf(id: string | undefined): { unit?: UnitId } {
	return id && isUnitId(id) ? { unit: id } : {};
}

function makeSlip(slip: Omit<WritingSlip, "id">): WritingSlip {
	return { ...slip, id: `${slip.kind}:${slip.rule}:${slip.start}` };
}

function capitalizedLike(word: string, like: string): string {
	const first = like[0] ?? "";
	return first !== first.toLowerCase() ? (word[0] ?? "").toUpperCase() + word.slice(1) : word;
}

function caseSlips(text: string, input: WritingCheckInput): WritingSlip[] {
	if (!input.lexicon) return [];
	return checkCases(text, input.language, input.lexicon).map((issue) => {
		const guide = guideForCase(input.language, issue);
		const shown = issue.forms.map((named) => `${named.form} (${named.name})`);
		const only = issue.forms.length === 1 ? issue.forms[0]!.form : undefined;
		return makeSlip({
			kind: "case",
			rule: issue.rule,
			focus: guide.focus,
			start: issue.start,
			end: issue.end,
			found: issue.found,
			help: [
				{ id: "question", text: guide.question },
				{ id: "rule", text: guide.rule },
				...(shown.length ? [{ id: "form" as const, text: `${shown.join(" or ")}, from ${quoted(issue.word)}.` }] : []),
			],
			...(only ? { expected: issue.found.replace(new RegExp(`${issue.word}$`, "u"), only) } : {}),
			...unitOf(guide.unit),
			...(issue.slug ? { slug: issue.slug } : {}),
		});
	});
}

function ruleSlips(text: string, tokens: readonly Token[], input: WritingCheckInput): WritingSlip[] {
	const issues = checkText(input.language, text, input.slovak)?.issues ?? [];
	const takenByRule = new Map<string, Set<number>>();
	return issues.flatMap((issue) => {
		const key = `${issue.rule}:${issue.found}`;
		const taken = takenByRule.get(key) ?? new Set<number>();
		takenByRule.set(key, taken);
		const span = spanOf(tokens, issue.found, taken);
		if (!span) return [];
		taken.add(span.start);
		const guide = guideForRule(input.language, issue.rule);
		return [
			makeSlip({
				kind: "rule",
				rule: issue.rule,
				focus: guide?.focus ?? "A rule of the language",
				start: span.start,
				end: span.end,
				found: text.slice(span.start, span.end),
				help: [
					...(guide
						? [
								{ id: "question" as const, text: guide.question },
								{ id: "rule" as const, text: guide.rule },
							]
						: []),
					{ id: "form", text: issue.fix ? `${quoted(issue.fix)}. ${issue.why}` : issue.why },
				],
				...(issue.fix ? { expected: issue.fix } : {}),
				...unitOf(guide?.unit),
			}),
		];
	});
}

function isSpellingVariant(language: string, word: string, twins: readonly string[]): boolean {
	if (language !== "russian") return false;
	const plain = (s: string) =>
		s
			.normalize("NFD")
			.replace(/\u0301/gu, "")
			.normalize("NFC")
			.replaceAll("ё", "е");
	return twins.some((twin) => plain(twin) === plain(word));
}

function spellingSlips(text: string, tokens: readonly Token[], input: WritingCheckInput): WritingSlip[] {
	const lexicon = input.lexicon;
	if (!lexicon) return [];
	const out: WritingSlip[] = [];
	for (const token of tokens) {
		const capital = token.text[0] !== token.text[0]!.toLowerCase();
		if (lexicon.isKnownForm(token.lower) || lexicon.isName(token.lower)) continue;
		if (capital && !token.opensSentence) continue;
		if (text[token.start - 1] === "-" || text[token.end] === "-") continue;
		const twins = lexicon.accentTwins(token.lower);
		const at = { start: token.start, end: token.end, found: token.text };
		if (twins.length) {
			if (isSpellingVariant(input.language, token.lower, twins)) continue;
			const forms = twins.map((twin) => capitalizedLike(twin, token.text));
			const slug = twins.length === 1 ? lexicon.entriesOf(twins[0]!)[0]?.slug : undefined;
			out.push(
				makeSlip({
					kind: "spelling",
					rule: "accent",
					focus: "Marks on letters",
					...at,
					help: [
						{ id: "question", text: "Say the word slowly. Does every letter carry the mark it needs, and no other?" },
						{
							id: "rule",
							text: `The letters are right. ${markDifference(token.lower, twins[0]!)}`,
						},
						{ id: "form", text: `${forms.map(quoted).join(" or ")}.` },
					],
					...(forms.length === 1 ? { expected: forms[0] } : {}),
					...(slug ? { slug } : {}),
				}),
			);
			continue;
		}
		if (capital || [...token.lower].length < NEAR_MIN_LENGTH) continue;
		const near = lexicon.nearTwins(token.lower).slice(0, NEAR_SHOWN);
		if (!near.length) continue;
		out.push(
			makeSlip({
				kind: "unsure",
				rule: "unknown-word",
				focus: "Spelling",
				...at,
				help: [
					{ id: "question", text: "Lanna does not know this word. Is it spelled the way you mean?" },
					{
						id: "form",
						text: `Close words Lanna knows: ${near
							.map((word) => {
								const gloss = input.gloss?.(word);
								return gloss ? `${word} (${gloss})` : word;
							})
							.join(", ")}.`,
					},
				],
			}),
		);
	}
	return out;
}

function markDifference(written: string, right: string): string {
	const a = [...written.normalize("NFC")];
	const b = [...right.normalize("NFC")];
	const changed = b.flatMap((letter, i) => (a[i] !== letter ? [{ from: a[i] ?? "", to: letter }] : []));
	const missing = changed.filter((c) => foldDiacritics(c.to) !== c.to && foldDiacritics(c.from) === c.from).length;
	const extra = changed.filter((c) => foldDiacritics(c.to) === c.to).length;
	if (changed.length === 1 && missing) return "One letter is missing its mark.";
	if (changed.length === 1 && extra) return "One letter has a mark it does not need.";
	if (changed.length === 1) return "One letter has the wrong mark.";
	return `${changed.length} letters have the wrong mark, or none.`;
}

function mixupSlips(tokens: readonly Token[], input: WritingCheckInput): WritingSlip[] {
	return (input.mixups ?? []).flatMap((mixup) => {
		const only = mixup.forms.map((forms, i) => new Set([...forms].filter((form) => !mixup.forms[1 - i]!.has(form))));
		const token = tokens.find((t) => only.some((forms) => forms.has(t.lower)));
		if (!token) return [];
		const [a, b] = mixup.words;
		const meanings = [a, b].map((word) => {
			const gloss = input.gloss?.(word);
			return gloss ? `${word} is ${quoted(gloss)}` : null;
		});
		return [
			makeSlip({
				kind: "mixup",
				rule: "mixup",
				focus: `${a} and ${b}`,
				start: token.start,
				end: token.end,
				found: token.text,
				help: [
					{ id: "question", text: `You have mixed up ${a} and ${b} before. Which one do you mean here?` },
					...(meanings.every(Boolean) ? [{ id: "rule" as const, text: `${meanings.join(", and ")}.` }] : []),
				],
			}),
		];
	});
}

const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) =>
	a.start < b.end && b.start < a.end;

export function isCertain(slip: Pick<WritingSlip, "kind">): boolean {
	return slip.kind !== "unsure" && slip.kind !== "mixup";
}

export function checkWritingText(raw: string, input: WritingCheckInput): WritingSlip[] {
	const text = raw.normalize("NFC");
	const tokens = tokensOf(text);
	const kept: WritingSlip[] = [];
	for (const slip of [
		...caseSlips(text, input),
		...ruleSlips(text, tokens, input),
		...spellingSlips(text, tokens, input),
		...mixupSlips(tokens, input),
	])
		if (!kept.some((other) => overlaps(other, slip))) kept.push(slip);
	return kept.sort((a, b) => a.start - b.start);
}

export interface SlipFix {
	start: number;
	end: number;
	fix: string;
}

export function applyFixes(raw: string, fixes: readonly SlipFix[]): string {
	return [...fixes]
		.sort((a, b) => b.start - a.start)
		.reduce((text, { start, end, fix }) => text.slice(0, start) + fix + text.slice(end), raw.normalize("NFC"));
}

export type FixVerdict =
	| { fixed: true }
	| { fixed: false; reason: "same" | "empty" | "unknown-word"; slip?: undefined }
	| { fixed: false; reason: "slip"; slip: WritingSlip };

export function tryFix(raw: string, slip: WritingSlip, attempt: string, input: WritingCheckInput): FixVerdict {
	const fix = attempt.normalize("NFC").replace(/\s+/gu, " ").trim();
	if (!wordCount(fix)) return { fixed: false, reason: "empty" };
	if (fix === slip.found) return { fixed: false, reason: "same" };
	const region = { start: slip.start, end: slip.start + fix.length };
	const left = checkWritingText(applyFixes(raw, [{ start: slip.start, end: slip.end, fix }]), input).find(
		(other) => isCertain(other) && overlaps(other, region),
	);
	if (left) return { fixed: false, reason: "slip", slip: left };
	const before = new Set(tokensOf(slip.found).map((token) => token.lower));
	const lexicon = input.lexicon;
	const unknown =
		lexicon &&
		tokensOf(fix).some(
			(token) => !before.has(token.lower) && !lexicon.isKnownForm(token.lower) && !lexicon.isName(token.lower),
		);
	return unknown ? { fixed: false, reason: "unknown-word" } : { fixed: true };
}

export function slipXp(slip: WritingSlip, helpUsed: number, fixed: boolean): number {
	if (!fixed || !isCertain(slip)) return 0;
	const spent = slip.help.slice(0, helpUsed).reduce((sum, step) => sum + HELP_COST[step.id], 0);
	return Math.max(1, SLIP_XP - spent);
}

export function textXp(text: string): number {
	return Math.min(TEXT_XP_CAP, Math.floor(wordCount(text) / WORDS_PER_XP));
}
