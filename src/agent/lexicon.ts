import * as fs from "node:fs";
import * as zlib from "node:zlib";
import { activeProfile, curriculumFile } from "../../config.ts";
import { foldDiacritics } from "../core/language.ts";
import { processWide } from "../core/process-wide.ts";
import { entryLemma, exampleText, type LexiconEntry } from "../core/review.ts";
import type { SlovakLookup } from "../core/slovak-check.ts";
import { profileLanguage } from "./profile-language.ts";

export interface Lexicon {
	entries: LexiconEntry[];
	bySlug: Map<string, LexiconEntry>;
	byForm: Map<string, LexiconEntry[]>;
	byFolded: Map<string, LexiconEntry[]>;
	source?: string;
	license?: string;
}

interface LexiconMeta {
	profile: string;
	filePath: string;
	bytes: number;
	tag: string;
}

const cache = processWide("lexicon", () => new Map<string, Lexicon | null>());
const metaByLexicon = processWide("lexicon.meta", () => new WeakMap<Lexicon, LexiconMeta>());

function lexiconPath(profile: string = activeProfile()): string {
	return curriculumFile(profile, "lexicon.json");
}

function tagOf(profile: string): string {
	return profileLanguage(profile)?.tag ?? "sk-SK";
}

// Unicode SpecialCasing defines locale-sensitive lowercasing only for Turkic (tr, az) and Lithuanian (lt).
export function fastLower(text: string, tag: string): string {
	const prefix = tag.slice(0, 2).toLowerCase();
	if (prefix === "tr" || prefix === "az" || prefix === "lt") {
		return text.toLocaleLowerCase(tag);
	}
	return text.toLowerCase();
}

export function lexiconMetadata(lexicon: Lexicon): LexiconMeta | undefined {
	return metaByLexicon.get(lexicon);
}

function pushUnique(map: Map<string, LexiconEntry[]>, key: string, entry: LexiconEntry): void {
	if (!key) return;
	const list = map.get(key);
	if (!list) map.set(key, [entry]);
	else if (list[list.length - 1] !== entry && !list.includes(entry)) list.push(entry);
}

function buildByForm(entries: readonly LexiconEntry[], tag: string): Map<string, LexiconEntry[]> {
	const byForm = new Map<string, LexiconEntry[]>();
	for (const entry of entries) {
		const lemma = entry.lemma ?? "";
		if (lemma) pushUnique(byForm, fastLower(lemma, tag), entry);
		if (entry.forms) {
			for (const form of entry.forms) {
				if (form) pushUnique(byForm, fastLower(form, tag), entry);
			}
		}
		if (entry.declension) {
			for (const form of entry.declension.singular) {
				if (form) pushUnique(byForm, fastLower(form, tag), entry);
			}
			for (const form of entry.declension.plural) {
				if (form) pushUnique(byForm, fastLower(form, tag), entry);
			}
		}
	}
	return byForm;
}

function buildByFolded(byForm: Map<string, LexiconEntry[]>): Map<string, LexiconEntry[]> {
	const byFolded = new Map<string, LexiconEntry[]>();
	for (const [lower, entries] of byForm) {
		const folded = foldDiacritics(lower);
		const existing = byFolded.get(folded);
		if (!existing) {
			byFolded.set(folded, entries.length === 1 ? [entries[0]!] : [...entries]);
		} else {
			for (const entry of entries) {
				if (existing[existing.length - 1] !== entry && !existing.includes(entry)) existing.push(entry);
			}
		}
	}
	return byFolded;
}

function readLexiconBuffer(filePath: string): Buffer {
	const diskBuffer = fs.readFileSync(filePath);
	if (filePath.endsWith(".br")) return zlib.brotliDecompressSync(diskBuffer);
	if (filePath.endsWith(".gz")) return zlib.gunzipSync(diskBuffer);
	return diskBuffer;
}

export function loadLexicon(profile: string = activeProfile()): Lexicon | null {
	if (cache.has(profile)) return cache.get(profile)!;
	let lexicon: Lexicon | null = null;
	try {
		const filePath = lexiconPath(profile);
		const rawBuffer = readLexiconBuffer(filePath);
		const raw = JSON.parse(rawBuffer.toString("utf-8")) as {
			words: LexiconEntry[];
			source?: string;
			license?: string;
		};
		const tag = tagOf(profile);
		const bySlug = new Map<string, LexiconEntry>();
		for (const entry of raw.words) {
			entry.lemma = entry.lemma ?? entry.sk ?? "";
			entry.sk = entry.sk ?? entry.lemma;
			entry.related = entry.related ?? [];
			for (const example of entry.examples ?? []) {
				example.text = example.text ?? example.sk ?? "";
				example.sk = example.sk ?? example.text;
				const compactExample = example as typeof example & { c?: [number, number] };
				if (!example.cloze && Array.isArray(compactExample.c) && compactExample.c.length === 2) {
					const [at, length] = compactExample.c;
					example.cloze = { answer: example.text.slice(at, at + length), at };
					delete compactExample.c;
				}
			}
			bySlug.set(entry.slug, entry);
		}
		let lazyByForm: Map<string, LexiconEntry[]> | null = null;
		let lazyByFolded: Map<string, LexiconEntry[]> | null = null;
		const built = {
			entries: raw.words,
			bySlug,
			source: raw.source,
			license: raw.license,
			get byForm(): Map<string, LexiconEntry[]> {
				if (!lazyByForm) lazyByForm = buildByForm(raw.words, tag);
				return lazyByForm;
			},
			get byFolded(): Map<string, LexiconEntry[]> {
				if (!lazyByFolded) {
					if (!lazyByForm) lazyByForm = buildByForm(raw.words, tag);
					lazyByFolded = buildByFolded(lazyByForm);
				}
				return lazyByFolded;
			},
		} as Lexicon;
		metaByLexicon.set(built, { profile, filePath, bytes: rawBuffer.byteLength, tag });
		lexicon = built;
	} catch {
		lexicon = null;
	}
	cache.set(profile, lexicon);
	return lexicon;
}

interface LookupResult {
	query: string;
	match: "exact" | "folded" | "english" | "none";
	entries: LexiconEntry[];
}

export function lookupWord(query: string, profile: string = activeProfile(), limit = 5): LookupResult {
	const lexicon = loadLexicon(profile);
	const tag = tagOf(profile);
	const lowered = fastLower(query.trim(), tag);
	if (!lexicon || !lowered) return { query, match: "none", entries: [] };
	const exact = lexicon.byForm.get(lowered);
	if (exact?.length) return { query, match: "exact", entries: exact.slice(0, limit) };
	const folded = lexicon.byFolded.get(foldDiacritics(lowered));
	if (folded?.length) return { query, match: "folded", entries: folded.slice(0, limit) };
	const pattern = new RegExp(`(^|[^a-z])${lowered.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`, "i");
	const english = lexicon.entries
		.filter((entry) => pattern.test(entry.en))
		.sort((left, right) => (left.rank ?? 1e9) - (right.rank ?? 1e9));
	if (english.length) return { query, match: "english", entries: english.slice(0, limit) };
	return { query, match: "none", entries: [] };
}

const lookups = processWide("lexicon.lookups", () => new Map<string, SlovakLookup | null>());
const sentenceKey = (sentence: string) =>
	sentence
		.normalize("NFC")
		.toLowerCase()
		.replace(/[.!?…"„“]/g, "")
		.replace(/\s+/g, " ")
		.trim();

export function slovakLookup(profile: string = activeProfile()): SlovakLookup | null {
	if (lookups.has(profile)) return lookups.get(profile)!;
	const lexicon = loadLexicon(profile);
	let lookup: SlovakLookup | null = null;
	if (lexicon) {
		const curated = new Set<string>();
		const allValidForms = new Set<string>();
		for (const entry of lexicon.entries) {
			allValidForms.add(entryLemma(entry).toLowerCase());
			for (const form of entry.forms ?? []) allValidForms.add(form.toLowerCase());
			for (const example of entry.examples) {
				if (example.src === "curated" && !example.rejected) curated.add(sentenceKey(exampleText(example)));
			}
		}
		const hrdinaFixes = new Map<string, string>();
		for (const entry of lexicon.entries) {
			if (entry.pos !== "noun" || entry.gender !== "masculine-animate") continue;
			const lemma = entryLemma(entry).toLowerCase();
			if (!lemma.endsWith("a")) continue;
			const stem = lemma.slice(0, -1);
			const rightForm = `${stem}om`;
			const wrongForm = `${stem}ou`;
			const hasRightForm = (entry.forms ?? []).some((form) => form.toLowerCase() === rightForm);
			if (hasRightForm && !allValidForms.has(wrongForm)) {
				hrdinaFixes.set(wrongForm, rightForm);
			}
		}
		lookup = {
			genders: (form) => [
				...new Set(
					(lexicon.byForm.get(form.toLowerCase()) ?? [])
						.filter((entry) => entry.pos === "noun" && entry.gender)
						.map((entry) => entry.gender!),
				),
			],
			isVerifiedExample: (text) => curated.has(sentenceKey(text)),
			hrdinaInstrumentalFix: (form) => hrdinaFixes.get(form.toLowerCase()) ?? null,
		};
	}
	lookups.set(profile, lookup);
	return lookup;
}

const CASES = ["nominative", "genitive", "dative", "accusative", "locative", "instrumental"];

export function formatEntry(entry: LexiconEntry, examples = 3): string {
	const lemma = entryLemma(entry);
	const lines = [
		`${lemma} — ${entry.en} (${entry.cat.toLowerCase()}${entry.gender ? `, ${entry.gender}` : ""}${entry.register ? `, ${entry.register}` : ""}${entry.rank ? `, frequency rank ${entry.rank}` : ""})`,
	];
	if (entry.declension) {
		lines.push(
			`  declension (checked against JÚĽŠ) singular: ${entry.declension.singular.map((form, index) => `${CASES[index]} ${form}`).join(", ")}`,
		);
		lines.push(`  plural: ${entry.declension.plural.map((form, index) => `${CASES[index]} ${form}`).join(", ")}`);
	} else if (entry.forms?.length) {
		lines.push(`  verified forms (unordered): ${entry.forms.join(", ")}`);
	} else {
		lines.push("  forms: not in the dictionary — do not present a form as certain without saying so");
	}
	for (const example of entry.examples.filter((item) => !item.rejected).slice(0, examples)) {
		lines.push(`  e.g. ${exampleText(example)} — ${example.en}`);
	}
	if (entry.related.length) lines.push(`  related: ${entry.related.slice(0, 6).join(", ")}`);
	return lines.join("\n");
}
