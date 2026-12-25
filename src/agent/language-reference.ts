import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import { processWide } from "../core/process-wide.ts";
import {
	referenceAspectPairs,
	referenceUnits,
	type AspectPair,
	type ReferenceUnit,
} from "../core/reference-contrast.ts";

interface ReferenceSource {
	folder: string;
	notForTheTutor: readonly string[];
	notAboutMeaning?: readonly string[];
}

const REFERENCES: Partial<Record<string, ReferenceSource>> = {
	slovak: {
		folder: "slovak-language",
		notForTheTutor: ["slovak-wiki-authoring", "practice-and-progression"],
		notAboutMeaning: [
			"orthography-and-punctuation",
			"phonology-and-orthography",
			"pronunciation-and-usage",
			"practice-and-progression",
			"slovak-wiki-authoring",
			"slovakia-context-handbook",
			"adjectives-pronouns-numerals",
			"morphology-reference",
			"nouns",
			"verb-forms",
		],
	},
	russian: { folder: "russian-language", notForTheTutor: ["practice-and-progression"] },
	estonian: { folder: "eesti-language", notForTheTutor: ["practice-and-progression"] },
};

export interface ReferenceChapter {
	id: string;
	title: string;
	markdown: string;
}

interface LanguageReference {
	units: ReferenceUnit[];
	aspectPairs: Array<AspectPair & { chapter: string }>;
}

function referenceDir(language: string): string | undefined {
	const source = REFERENCES[language];
	return source && path.join(PATHS.root, ".claude", "skills", source.folder, "references");
}

const cache = processWide("languageReference", () => new Map<string, LanguageReference | null>());

export function languageReference(language: string, tag: string): LanguageReference | null {
	if (cache.has(language)) return cache.get(language)!;
	const source = REFERENCES[language];
	const notAboutMeaning = source?.notAboutMeaning;
	const dir = referenceDir(language);
	let reference: LanguageReference | null = null;
	if (notAboutMeaning && dir && fs.existsSync(/*turbopackIgnore: true*/ dir)) {
		reference = { units: [], aspectPairs: [] };
		for (const file of fs.readdirSync(/*turbopackIgnore: true*/ dir).filter((f) => f.endsWith(".md"))) {
			const id = file.replace(/\.md$/, "");
			if (notAboutMeaning.includes(id)) continue;
			const markdown = fs.readFileSync(/*turbopackIgnore: true*/ path.join(dir, file), "utf-8");
			const chapter = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? id;
			reference.units.push(...referenceUnits(markdown, chapter, tag));
			reference.aspectPairs.push(...referenceAspectPairs(markdown).map((p) => ({ ...p, chapter })));
		}
	}
	cache.set(language, reference);
	return reference;
}

const chapterCache = processWide("referenceChapters", () => new Map<string, ReferenceChapter[]>());

export function referenceChapters(language: string): ReferenceChapter[] {
	const cached = chapterCache.get(language);
	if (cached) return cached;
	const dir = referenceDir(language);
	const chapters: ReferenceChapter[] = [];
	if (dir && fs.existsSync(/*turbopackIgnore: true*/ dir)) {
		for (const file of fs.readdirSync(/*turbopackIgnore: true*/ dir).sort()) {
			const id = path.basename(file, ".md");
			if (!file.endsWith(".md") || REFERENCES[language]!.notForTheTutor.includes(id)) continue;
			const markdown = fs.readFileSync(/*turbopackIgnore: true*/ path.join(dir, file), "utf-8");
			chapters.push({ id, title: markdown.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? id, markdown });
		}
	}
	chapterCache.set(language, chapters);
	return chapters;
}
