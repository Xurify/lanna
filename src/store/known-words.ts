import path from "node:path";
import { PATHS } from "../../config.ts";
import { readJsonCached, writeJsonAtomicCached } from "./file-cache.ts";

interface KnownWordsFile {
	updatedAt?: string;
	words: Record<string, { lemma: string; at: string }>;
}

interface KnownWordsCacheValue {
	file: KnownWordsFile;
	slugSet: ReadonlySet<string>;
}

const FILE = () => path.join(PATHS.data, "known.json");

function parseKnownWords(raw: string): KnownWordsCacheValue {
	const parsed = JSON.parse(raw) as Partial<KnownWordsFile>;
	const words = parsed.words && typeof parsed.words === "object" ? parsed.words : {};
	const file: KnownWordsFile = {
		...(parsed.updatedAt ? { updatedAt: parsed.updatedAt } : {}),
		words,
	};
	return { file, slugSet: new Set(Object.keys(words)) };
}

function emptyKnownWords(): KnownWordsCacheValue {
	return { file: { words: {} }, slugSet: new Set() };
}

function readCached(): { value: KnownWordsCacheValue; generation: number } {
	const result = readJsonCached<KnownWordsCacheValue>(FILE(), parseKnownWords, emptyKnownWords);
	return { value: result.value, generation: result.generation };
}

function write(value: KnownWordsFile): void {
	const copy: KnownWordsFile = {
		...(value.updatedAt ? { updatedAt: value.updatedAt } : {}),
		words: { ...value.words },
	};
	const cachedValue: KnownWordsCacheValue = { file: copy, slugSet: new Set(Object.keys(copy.words)) };
	writeJsonAtomicCached(FILE(), JSON.stringify(copy, null, "\t"), cachedValue);
}

function read(): KnownWordsFile {
	const cached = readCached().value.file;
	return {
		...(cached.updatedAt ? { updatedAt: cached.updatedAt } : {}),
		words: { ...cached.words },
	};
}

export const knownWordStore = {
	read,
	readSnapshot(): { file: Readonly<KnownWordsFile>; slugSet: ReadonlySet<string>; generation: number } {
		const result = readCached();
		return { file: result.value.file, slugSet: result.value.slugSet, generation: result.generation };
	},
	markMany(words: readonly { slug: string; lemma: string }[], now = new Date()): number {
		const current = read();
		const at = now.toISOString();
		let added = 0;
		for (const { slug, lemma } of words) {
			if (Object.hasOwn(current.words, slug)) continue;
			current.words[slug] = { lemma, at };
			added += 1;
		}
		if (added > 0) {
			current.updatedAt = at;
			write(current);
		}
		return added;
	},
	unmarkMany(slugs: readonly string[], now = new Date()): number {
		const current = read();
		let removed = 0;
		for (const slug of slugs) {
			if (!Object.hasOwn(current.words, slug)) continue;
			delete current.words[slug];
			removed += 1;
		}
		if (removed > 0) {
			current.updatedAt = now.toISOString();
			write(current);
		}
		return removed;
	},
	has(slug: string): boolean {
		return readCached().value.slugSet.has(slug);
	},
	slugSet(): ReadonlySet<string> {
		return readCached().value.slugSet;
	},
	slugs(): Set<string> {
		return new Set(readCached().value.slugSet);
	},
	updatedAt(): string | undefined {
		return readCached().value.file.updatedAt;
	},
	set(slug: string, lemma: string, known: boolean, now = new Date()): boolean {
		const current = read();
		const existed = Object.hasOwn(current.words, slug);
		if (known === existed) return known;
		if (known) current.words[slug] = { lemma, at: now.toISOString() };
		else delete current.words[slug];
		current.updatedAt = now.toISOString();
		write(current);
		return known;
	},
};
