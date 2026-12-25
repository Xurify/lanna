import { randomUUID } from "node:crypto";
import { activeProfile } from "../../config.ts";
import { loadLexicon, slovakLookup, type Lexicon } from "../agent/lexicon.ts";
import { addMinutes } from "../core/active-time.ts";
import { foldDiacritics } from "../core/language.ts";
import { mixupList, type MixupEvent } from "../core/mixups.ts";
import { processWide } from "../core/process-wide.ts";
import { dayKey, entryLemma, exampleText } from "../core/review.ts";
import { flagWeak, tallyWeak } from "../core/weak-spots.ts";
import { formsOfEntry } from "../core/pairs.ts";
import {
	applyFixes,
	checkWritingText,
	isCertain,
	slipXp,
	textXp,
	tryFix,
	wordCount,
	type FixVerdict,
	type WritingCheckInput,
	type WritingLexicon,
	type WritingMixup,
	type WritingSlip,
} from "../core/writing-check.ts";
import {
	WEAK_WRITING_SLIPS,
	writingSlipsOnUnit,
	type WritingCheck,
	type WritingOutcome,
	type WrittenSlip,
	type WrittenText,
} from "../core/writing-analysis.ts";
import { FREE_PROMPT, MISSED_WORDS_PROMPT_ID, promptsForChapter, type WritingPrompt } from "../core/writing-prompts.ts";
import { WRITING_MAX_CHARS } from "../core/writing.ts";
import { progressStore } from "../store/progress.ts";
import { appendWrittenText, readWrittenTexts } from "../store/written-texts.ts";
import { activeLanguage } from "./active-language.ts";
import { refreshWritingSnapshot } from "./mistakes-snapshot.ts";
import { noteMixups } from "./mixups.ts";
import { knownWords } from "./reading.ts";
import { enqueueWords } from "./review.ts";
import { progressSummary } from "./lesson.ts";

const WORD = /[\p{L}\p{M}]+/gu;

const EXTRA_FORMS = ["oci"];
const EXTRA_NAMES = ["lucia"];

interface WordLists {
	forms: Set<string>;
	names: Set<string>;
	folded: Map<string, string[]>;
	letters: string[];
}

const lists = processWide("written-text.words", () => new WeakMap<Lexicon, WordLists>());

function wordLists(lexicon: Lexicon): WordLists {
	const kept = lists.get(lexicon);
	if (kept) return kept;
	const forms = new Set<string>(EXTRA_FORMS);
	const capitalized = new Set<string>(EXTRA_NAMES);
	for (const entry of lexicon.entries) {
		const lemma = entryLemma(entry);
		const list = lemma[0] === lemma[0]?.toLowerCase() ? forms : capitalized;
		for (const form of [lemma, ...(entry.forms ?? [])]) list.add(form.normalize("NFC").toLowerCase());
		for (const example of entry.examples) {
			if (example.rejected) continue;
			for (const [word] of exampleText(example).normalize("NFC").matchAll(WORD)) {
				(word[0] === word[0]!.toLowerCase() ? forms : capitalized).add(word.toLowerCase());
			}
		}
	}
	const folded = new Map<string, string[]>();
	const letters = new Set<string>();
	for (const form of forms) {
		const key = foldDiacritics(form);
		const twins = folded.get(key);
		if (twins) twins.push(form);
		else folded.set(key, [form]);
		for (const letter of form) if (/\p{L}/u.test(letter)) letters.add(letter);
	}
	const built = { forms, names: capitalized, folded, letters: [...letters] };
	lists.set(lexicon, built);
	return built;
}

function oneEditAway(word: string, letters: readonly string[]): string[] {
	const chars = [...word];
	const out: string[] = [];
	for (let i = 0; i <= chars.length; i++) {
		const before = chars.slice(0, i).join("");
		if (i < chars.length) {
			const after = chars.slice(i + 1).join("");
			out.push(before + after);
			for (const letter of letters) out.push(before + letter + after);
		}
		if (i < chars.length - 1) out.push(before + chars[i + 1]! + chars[i]! + chars.slice(i + 2).join(""));
		const rest = chars.slice(i).join("");
		for (const letter of letters) out.push(before + letter + rest);
	}
	return [...new Set(out)];
}

function writingLexicon(lexicon: Lexicon): WritingLexicon {
	const words = wordLists(lexicon);
	const { known } = knownWords(lexicon);
	const familiarity = (word: string) => {
		const entries = lexicon.byForm.get(word) ?? [];
		if (entries.some((entry) => known.has(entry.slug))) return 0;
		return entries.length ? 1 + Math.min(...entries.map((entry) => entry.rank ?? 1e6)) : 1e7;
	};
	return {
		entriesOf: (form) => lexicon.byForm.get(form) ?? [],
		isKnownForm: (word) => words.forms.has(word),
		isName: (word) => words.names.has(word),
		accentTwins: (word) => words.folded.get(foldDiacritics(word)) ?? [],
		nearTwins: (word) =>
			oneEditAway(word, words.letters)
				.filter((candidate) => candidate !== word && words.forms.has(candidate))
				.sort((a, b) => familiarity(a) - familiarity(b)),
	};
}

function openMixups(lexicon: Lexicon): WritingMixup[] {
	const tag = activeLanguage().tag;
	return mixupList(progressStore.readSnapshot().record.mixups)
		.filter((mixup) => mixup.status === "active")
		.flatMap((mixup) => {
			const entries = mixup.words.map((word) =>
				(lexicon.byForm.get(word.toLowerCase()) ?? []).find((e) => entryLemma(e) === word),
			);
			const [a, b] = entries;
			return a && b
				? [
						{
							words: mixup.words,
							forms: [new Set(formsOfEntry(a, tag)), new Set(formsOfEntry(b, tag))],
						} as WritingMixup,
					]
				: [];
		});
}

function checkInput(): WritingCheckInput {
	const lexicon = loadLexicon();
	const slovak = activeProfile() === "slovak" ? slovakLookup() : null;
	return {
		language: activeProfile(),
		...(lexicon
			? {
					lexicon: writingLexicon(lexicon),
					mixups: openMixups(lexicon),
					gloss: (word: string) => lexicon.byForm.get(word.toLowerCase())?.[0]?.en.split(";")[0]!.trim(),
				}
			: {}),
		...(slovak ? { slovak } : {}),
	};
}

function cleanText(raw: string): string {
	const text = raw.normalize("NFC").trim();
	if (!wordCount(text) || text.length > WRITING_MAX_CHARS)
		throw new Error(`Write a short text, up to ${WRITING_MAX_CHARS} characters.`);
	return text;
}

export function checkWritten(raw: string): WritingCheck {
	const text = cleanText(raw);
	const input = checkInput();
	return {
		text,
		slips: checkWritingText(text, input),
		words: wordCount(text),
		xp: textXp(text),
		hasDictionary: !!input.lexicon,
	};
}

export function tryWrittenFix(raw: string, slipId: string, attempt: string): FixVerdict {
	const text = cleanText(raw);
	const input = checkInput();
	const slip = checkWritingText(text, input).find((candidate) => candidate.id === slipId);
	if (!slip) throw new Error("This text has changed since it was checked. Check it again.");
	return tryFix(text, slip, attempt, input);
}

export interface FinishedSlip {
	id: string;
	help: number;
	fix?: string;
}

const clampHelp = (slip: WritingSlip, help: number) =>
	Math.max(0, Math.min(slip.help.length, Number.isInteger(help) ? help : 0));

function wordsKnown(text: string, lexicon: Lexicon | null): number {
	if (!lexicon) return 0;
	const { known } = knownWords(lexicon);
	const words = new Set([...text.matchAll(WORD)].map((match) => match[0].toLowerCase()));
	return [...words].filter((word) => (lexicon.byForm.get(word) ?? []).some((entry) => known.has(entry.slug))).length;
}

function outcomeOf(text: WrittenText, queued: string[], duplicate: boolean): WritingOutcome {
	const fixed = text.slips.filter((slip) => slip.fix !== undefined);
	return {
		text,
		alone: fixed.filter((slip) => slip.help === 0).length,
		helped: fixed.filter((slip) => slip.help > 0).length,
		left: text.slips.length - fixed.length,
		queued,
		known: wordsKnown(text.final, loadLexicon()),
		summaryXp: text.xp,
		duplicate,
	};
}

export function finishWritten(
	input: { text: string; prompt: string; slips: readonly FinishedSlip[]; ms: number; tz?: number },
	now = new Date(),
): WritingOutcome {
	const raw = cleanText(input.text);
	const day = dayKey(now, input.tz);
	const again = readWrittenTexts().find((kept) => kept.day === day && kept.text === raw);
	if (again) return outcomeOf(again, [], true);

	const check = checkInput();
	const answers = new Map(input.slips.map((slip) => [slip.id, slip]));
	const settled = checkWritingText(raw, check).map((slip) => {
		const answer = answers.get(slip.id);
		const attempt = answer?.fix?.normalize("NFC").replace(/\s+/gu, " ").trim();
		const fixed = attempt !== undefined && tryFix(raw, slip, attempt, check).fixed;
		return { slip, help: clampHelp(slip, answer?.help ?? 0), ...(fixed ? { fix: attempt } : {}) };
	});
	const counted = settled.filter(({ slip, fix }) => isCertain(slip) || (slip.kind === "unsure" && fix !== undefined));
	const slips: WrittenSlip[] = counted.map(({ slip, help, fix }) => ({
		kind: slip.kind,
		rule: slip.rule,
		focus: slip.focus,
		found: slip.found,
		help,
		...(fix !== undefined ? { fix } : {}),
		...(slip.expected ? { expected: slip.expected } : {}),
		...(slip.unit ? { unit: slip.unit } : {}),
		...(slip.slug ? { slug: slip.slug } : {}),
	}));
	const final = applyFixes(
		raw,
		settled.flatMap(({ slip, fix }) => (fix === undefined ? [] : [{ start: slip.start, end: slip.end, fix }])),
	);
	const written: WrittenText = {
		id: randomUUID(),
		at: now.toISOString(),
		day,
		prompt: input.prompt,
		text: raw,
		final,
		words: wordCount(final),
		slips,
		xp: textXp(raw) + settled.reduce((sum, { slip, help, fix }) => sum + slipXp(slip, help, fix !== undefined), 0),
		ms: Math.max(0, input.ms),
	};
	appendWrittenText(written);

	const progress = progressStore.read();
	const today = (progress.days[day] ??= { xp: 0, lessons: 0, reps: 0, reviews: 0 });
	today.xp += written.xp;
	today.writings = (today.writings ?? 0) + 1;
	addMinutes(today, "writing", written.ms);
	progress.xp += written.xp;
	const texts = readWrittenTexts();
	for (const unit of new Set(slips.flatMap((slip) => slip.unit ?? []))) {
		const mine = slips.filter((slip) => slip.unit === unit);
		progress.weak = tallyWeak(progress.weak ?? {}, unit, 0, mine.length, now).weak;
		if (!progress.weak[unit] && writingSlipsOnUnit(texts, unit, now) >= WEAK_WRITING_SLIPS) {
			const last = mine.at(-1)!;
			progress.weak = flagWeak(progress.weak, unit, "writing", `wrote “${last.found}”`, now);
		}
	}
	noteMixups(progress, mixupEvents(settled, raw, now));
	progressStore.write(progress);

	const queued = enqueueWords([...new Set(slips.flatMap((slip) => slip.slug ?? []))], now);
	refreshWritingSnapshot(now);
	progressSummary(input.tz, now);
	return outcomeOf(written, queued, false);
}

function mixupEvents(
	settled: ReadonlyArray<{ slip: WritingSlip; fix?: string }>,
	text: string,
	now: Date,
): MixupEvent[] {
	const lexicon = loadLexicon();
	if (!lexicon) return [];
	return settled.flatMap(({ slip, fix }) => {
		if (slip.kind !== "mixup" || fix === undefined) return [];
		const wanted = lexicon.byForm.get(fix.toLowerCase())?.[0];
		if (!wanted) return [];
		return [
			{
				slug: wanted.slug,
				answer: fix,
				given: slip.found,
				verdict: "wrong" as const,
				sentence: applyFixes(text, [{ start: slip.start, end: slip.end, fix }]),
				at: now.toISOString(),
			},
		];
	});
}

export function writingPromptsFor(chapter: string): WritingPrompt[] {
	const written = readWrittenTexts().filter((text) => text.prompt !== MISSED_WORDS_PROMPT_ID).length;
	return [...promptsForChapter(chapter, written), FREE_PROMPT];
}
