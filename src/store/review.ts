import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import { processWide } from "../core/process-wide.ts";
import { DEFAULT_REVIEW_SETTINGS, type ReviewCard, type ReviewLogEntry, type ReviewSettings } from "../core/review.ts";
import {
	appendJsonlCached,
	bumpGeneration,
	fileCacheEpoch,
	readJsonCached,
	readJsonlCached,
	sameStat,
	statFile,
	writeJsonAtomicCached,
	type FileStatSignature,
} from "./file-cache.ts";

const CARDS_FILE = () => path.join(PATHS.review, "cards.json");
const LOG_FILE = () => path.join(PATHS.review, "log.jsonl");
const META_FILE = () => path.join(PATHS.review, "meta.json");

interface ReviewMeta {
	settings: ReviewSettings;
	introduced: Record<string, number>;
}

export interface ReviewCardsSnapshot {
	cards: Readonly<Record<string, ReviewCard>>;
	list: readonly ReviewCard[];
	bySlug: ReadonlyMap<string, readonly ReviewCard[]>;
	generation: number;
}

export interface ReviewLogSnapshot {
	entries: readonly ReviewLogEntry[];
	knownRemovals: ReadonlyMap<string, { slug: string; lemma: string; at: string }>;
	generation: number;
}

export interface ReviewLogSummarySnapshot {
	recentEntries: readonly ReviewLogEntry[];
	knownRemovals: ReadonlyMap<string, { slug: string; lemma: string; at: string }>;
	generation: number;
}

interface DerivedCardsIndex {
	file: string;
	generation: number;
	snapshot: ReviewCardsSnapshot;
}

interface DerivedLogIndex {
	file: string;
	generation: number;
	entriesRef: readonly ReviewLogEntry[];
	processedCount: number;
	knownRemovals: Map<string, { slug: string; lemma: string; at: string }>;
}

interface DerivedLogSummaryIndex {
	file: string;
	epoch: number;
	stat: FileStatSignature | null;
	generation: number;
	tailFloorMs: number;
	recentEntries: ReviewLogEntry[];
	knownRemovals: Map<string, { slug: string; lemma: string; at: string }>;
}

const KNOWN_REMOVED_NEEDLE = Buffer.from('"knownRemoved"', "utf-8");

const derived = processWide("store.review.derived", () => ({
	cards: new Map<string, DerivedCardsIndex>(),
	log: new Map<string, DerivedLogIndex>(),
	logSummary: new Map<string, DerivedLogSummaryIndex>(),
}));

function buildCardsSnapshot(cards: Record<string, ReviewCard>, generation: number): ReviewCardsSnapshot {
	const list = Object.values(cards);
	const bySlug = new Map<string, ReviewCard[]>();
	for (const card of list) {
		const bucket = bySlug.get(card.slug);
		if (bucket) bucket.push(card);
		else bySlug.set(card.slug, [card]);
	}
	return { cards, list, bySlug, generation };
}

function getCardsSnapshot(): ReviewCardsSnapshot {
	const file = CARDS_FILE();
	const result = readJsonCached<Record<string, ReviewCard>>(
		file,
		(raw) => JSON.parse(raw) as Record<string, ReviewCard>,
		() => ({}),
	);
	const cached = derived.cards.get(file);
	if (cached && cached.generation === result.generation) return cached.snapshot;
	const snapshot = buildCardsSnapshot(result.value, result.generation);
	derived.cards.set(file, { file, generation: result.generation, snapshot });
	return snapshot;
}

function scanLogSummary(
	file: string,
	tailFloorMs: number,
): { recentEntries: ReviewLogEntry[]; knownRemovals: Map<string, { slug: string; lemma: string; at: string }> } {
	const knownRemovals = new Map<string, { slug: string; lemma: string; at: string }>();
	const recentReversed: ReviewLogEntry[] = [];
	let raw: Buffer;
	try {
		raw = fs.readFileSync(file);
	} catch {
		return { recentEntries: [], knownRemovals };
	}

	let searchFrom = 0;
	while (searchFrom < raw.length) {
		const hit = raw.indexOf(KNOWN_REMOVED_NEEDLE, searchFrom);
		if (hit < 0) break;
		let lineStart = raw.lastIndexOf(0x0a, hit);
		lineStart = lineStart < 0 ? 0 : lineStart + 1;
		let lineEnd = raw.indexOf(0x0a, hit);
		if (lineEnd < 0) lineEnd = raw.length;
		const lineText = raw.subarray(lineStart, lineEnd).toString("utf-8").trim();
		if (lineText) {
			try {
				const entry = JSON.parse(lineText) as ReviewLogEntry;
				if (entry.knownRemoved) {
					knownRemovals.set(entry.knownRemoved.slug, { ...entry.knownRemoved, at: entry.reviewedAt });
				}
			} catch {
				// Ignore malformed JSONL lines to match readLog semantics.
			}
		}
		searchFrom = lineEnd + 1;
	}

	let cursor = raw.length;
	while (cursor > 0) {
		while (cursor > 0 && (raw[cursor - 1] === 0x0a || raw[cursor - 1] === 0x0d)) {
			cursor -= 1;
		}
		if (cursor === 0) break;
		const lineEnd = cursor;
		const prevNewline = raw.lastIndexOf(0x0a, lineEnd - 1);
		const lineStart = prevNewline < 0 ? 0 : prevNewline + 1;
		cursor = lineStart;
		const lineText = raw.subarray(lineStart, lineEnd).toString("utf-8").trim();
		if (!lineText) continue;
		try {
			const entry = JSON.parse(lineText) as ReviewLogEntry;
			const reviewedMs = Date.parse(entry.reviewedAt ?? "");
			if (!Number.isNaN(reviewedMs) && reviewedMs < tailFloorMs) {
				break;
			}
			recentReversed.push(entry);
		} catch {
			// Ignore malformed JSONL lines to match readLog semantics.
		}
	}

	recentReversed.reverse();
	return { recentEntries: recentReversed, knownRemovals };
}

function getLogSummarySnapshot(tailFloorMs: number): ReviewLogSummarySnapshot {
	const file = LOG_FILE();
	const epoch = fileCacheEpoch();
	const currentStat = statFile(file);
	const cached = derived.logSummary.get(file);
	if (cached && cached.epoch === epoch && tailFloorMs >= cached.tailFloorMs) {
		if (!currentStat && cached.stat === null) {
			return {
				recentEntries: cached.recentEntries,
				knownRemovals: cached.knownRemovals,
				generation: cached.generation,
			};
		}
		if (currentStat && cached.stat && sameStat(cached.stat, currentStat)) {
			return {
				recentEntries: cached.recentEntries,
				knownRemovals: cached.knownRemovals,
				generation: cached.generation,
			};
		}
	}
	const generation = currentStat ? bumpGeneration() : 0;
	const effectiveFloorMs = Math.min(tailFloorMs, Date.now() - 3 * 86_400_000);
	const scanned = currentStat
		? scanLogSummary(file, effectiveFloorMs)
		: { recentEntries: [], knownRemovals: new Map<string, { slug: string; lemma: string; at: string }>() };
	derived.logSummary.set(file, {
		file,
		epoch,
		stat: currentStat,
		generation,
		tailFloorMs: effectiveFloorMs,
		recentEntries: scanned.recentEntries,
		knownRemovals: scanned.knownRemovals,
	});
	return { recentEntries: scanned.recentEntries, knownRemovals: scanned.knownRemovals, generation };
}

function getLogSnapshot(): ReviewLogSnapshot {
	const file = LOG_FILE();
	const result = readJsonlCached<ReviewLogEntry>(file);
	const cached = derived.log.get(file);
	if (cached && cached.generation === result.generation) {
		return { entries: result.entries, knownRemovals: cached.knownRemovals, generation: result.generation };
	}

	let knownRemovals: Map<string, { slug: string; lemma: string; at: string }>;
	let startIndex = 0;
	if (
		cached &&
		cached.entriesRef === result.entries &&
		result.entries.length >= cached.processedCount &&
		cached.processedCount > 0
	) {
		knownRemovals = cached.knownRemovals;
		startIndex = cached.processedCount;
	} else {
		knownRemovals = new Map();
	}

	for (let index = startIndex; index < result.entries.length; index++) {
		const entry = result.entries[index]!;
		if (entry.knownRemoved) {
			knownRemovals.set(entry.knownRemoved.slug, { ...entry.knownRemoved, at: entry.reviewedAt });
		}
	}

	derived.log.set(file, {
		file,
		generation: result.generation,
		entriesRef: result.entries,
		processedCount: result.entries.length,
		knownRemovals,
	});
	return { entries: result.entries, knownRemovals, generation: result.generation };
}

function parseMeta(raw: string): ReviewMeta {
	const parsed = JSON.parse(raw) as Partial<ReviewMeta>;
	return {
		settings: { ...DEFAULT_REVIEW_SETTINGS, ...(parsed.settings ?? {}) },
		introduced: parsed.introduced ?? {},
	};
}

function defaultMeta(): ReviewMeta {
	return { settings: { ...DEFAULT_REVIEW_SETTINGS }, introduced: {} };
}

export const reviewStore = {
	readCardsSnapshot(): ReviewCardsSnapshot {
		return getCardsSnapshot();
	},
	readCards(): Record<string, ReviewCard> {
		return { ...getCardsSnapshot().cards };
	},
	writeCards(cards: Record<string, ReviewCard>): void {
		const file = CARDS_FILE();
		const copy = { ...cards };
		const generation = writeJsonAtomicCached(file, JSON.stringify(copy), copy);
		derived.cards.set(file, { file, generation, snapshot: buildCardsSnapshot(copy, generation) });
	},
	updateCard(card: ReviewCard): ReviewCardsSnapshot {
		const file = CARDS_FILE();
		const current = getCardsSnapshot();
		const previous = current.cards[card.id];
		const nextCards = { ...current.cards, [card.id]: card };
		const generation = writeJsonAtomicCached(file, JSON.stringify(nextCards), nextCards);

		const nextList = current.list.slice();
		if (previous) {
			const existingIndex = nextList.indexOf(previous);
			if (existingIndex >= 0) nextList[existingIndex] = card;
			else nextList.push(card);
		} else {
			nextList.push(card);
		}

		const nextBySlug = new Map(current.bySlug);
		if (previous && previous.slug !== card.slug) {
			const oldBucket = nextBySlug.get(previous.slug);
			if (oldBucket) {
				const filtered = oldBucket.filter((entry) => entry.id !== previous.id);
				if (filtered.length > 0) nextBySlug.set(previous.slug, filtered);
				else nextBySlug.delete(previous.slug);
			}
		}
		const slugBucket = nextBySlug.get(card.slug);
		if (slugBucket) {
			const nextBucket =
				previous && previous.slug === card.slug
					? slugBucket.map((entry) => (entry.id === card.id ? card : entry))
					: [...slugBucket, card];
			nextBySlug.set(card.slug, nextBucket);
		} else {
			nextBySlug.set(card.slug, [card]);
		}

		const snapshot: ReviewCardsSnapshot = {
			cards: nextCards,
			list: nextList,
			bySlug: nextBySlug,
			generation,
		};
		derived.cards.set(file, { file, generation, snapshot });
		return snapshot;
	},
	appendLog(entry: ReviewLogEntry): void {
		fs.mkdirSync(PATHS.review, { recursive: true });
		const file = LOG_FILE();
		const beforeStat = statFile(file);
		const generation = appendJsonlCached(file, entry);
		const cached = derived.log.get(file);
		if (cached) {
			if (beforeStat !== null) {
				if (entry.knownRemoved) {
					cached.knownRemovals.set(entry.knownRemoved.slug, { ...entry.knownRemoved, at: entry.reviewedAt });
				}
				cached.processedCount += 1;
				cached.generation = generation;
			} else {
				derived.log.delete(file);
			}
		}
		const cachedSummary = derived.logSummary.get(file);
		if (cachedSummary && cachedSummary.epoch === fileCacheEpoch()) {
			const statMatchesBefore =
				cachedSummary.stat === null
					? beforeStat === null
					: beforeStat !== null && sameStat(cachedSummary.stat, beforeStat);
			const afterStat = statMatchesBefore ? statFile(file) : null;
			if (afterStat) {
				if (entry.knownRemoved) {
					cachedSummary.knownRemovals.set(entry.knownRemoved.slug, { ...entry.knownRemoved, at: entry.reviewedAt });
				}
				cachedSummary.recentEntries.push(entry);
				cachedSummary.generation = generation;
				cachedSummary.stat = afterStat;
			} else {
				derived.logSummary.delete(file);
			}
		}
	},
	readLogSummarySnapshot(tailFloorMs = Date.now() - 2 * 86_400_000): ReviewLogSummarySnapshot {
		return getLogSummarySnapshot(tailFloorMs);
	},
	readLogSnapshot(): ReviewLogSnapshot {
		return getLogSnapshot();
	},
	readLog(): readonly ReviewLogEntry[] {
		return getLogSnapshot().entries;
	},
	readMetaSnapshot(): { meta: Readonly<ReviewMeta>; generation: number } {
		const result = readJsonCached<ReviewMeta>(META_FILE(), parseMeta, defaultMeta);
		return { meta: result.value, generation: result.generation };
	},
	readMeta(): ReviewMeta {
		const meta = readJsonCached<ReviewMeta>(META_FILE(), parseMeta, defaultMeta).value;
		return {
			settings: { ...meta.settings },
			introduced: { ...meta.introduced },
		};
	},
	writeMeta(meta: ReviewMeta): void {
		const normalized: ReviewMeta = {
			settings: { ...DEFAULT_REVIEW_SETTINGS, ...meta.settings },
			introduced: { ...meta.introduced },
		};
		writeJsonAtomicCached(META_FILE(), JSON.stringify(normalized), normalized);
	},
};
