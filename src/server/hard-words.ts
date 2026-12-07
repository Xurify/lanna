import { activeProfile } from "../../config.ts";
import { reviewEntryWordVerdict, type HardWord } from "../core/hard-words.ts";
import { processWide } from "../core/process-wide.ts";
import type { ReviewCard, ReviewLogEntry } from "../core/review.ts";
import { reviewStore } from "../store/review.ts";
import { activeLanguage } from "./active-language.ts";

const DAY_MS = 86_400_000;
const TWELVE_HOURS_MS = 12 * 3_600_000;

interface SlugAccumulator {
	card: ReviewCard;
	members: ReviewCard[];
	lapses: number;
	history: ReviewLogEntry[];
	lastAtMs: number;
	sorted: boolean;
}

interface HardWordsCacheEntry {
	cardsGeneration: number;
	logGeneration: number;
	logCount: number;
	byId: Map<string, ReviewCard>;
	groups: Map<string, SlugAccumulator>;
	hardBySlug: Map<string, { item: HardWord; lastWrongMs: number }>;
	result: HardWord[];
}

const cache = processWide("server.hardWords.cache", () => new Map<string, HardWordsCacheEntry>());

function localDayNumber(timestampMs: number, tzOffsetMinutes: number | undefined): number {
	const offsetMinutes = tzOffsetMinutes ?? new Date(timestampMs).getTimezoneOffset();
	return Math.floor((timestampMs - offsetMinutes * 60_000) / DAY_MS);
}

function evaluateSlug(
	group: SlugAccumulator,
	byId: Map<string, ReviewCard>,
	langTag: string,
	tzOffset: number | undefined,
): { item: HardWord; lastWrongMs: number } | null {
	const { card, members, lapses, history } = group;
	if (!group.sorted && history.length > 1) {
		history.sort((left, right) => Date.parse(left.reviewedAt) - Date.parse(right.reviewedAt));
		group.sorted = true;
	}
	let wrongs = 0;
	let lastWrongAt = "";
	let lastWrongMs = -Infinity;
	let lastWrongDay = Number.NaN;
	const cleanDays = new Set<number>();
	let neighborMisses: Map<string, number> | null = null;

	for (const entry of history) {
		const reviewedMs = Date.parse(entry.reviewedAt);
		if (!Number.isFinite(reviewedMs)) continue;
		const dayNumber = localDayNumber(reviewedMs, tzOffset);
		const targetCard = byId.get(entry.cardId);
		if (!targetCard) continue;
		const verdict = reviewEntryWordVerdict(targetCard, entry, langTag);
		if (entry.verdict === "wrong" && verdict !== "wrong") {
			if (!neighborMisses) neighborMisses = new Map();
			neighborMisses.set(entry.cardId, (neighborMisses.get(entry.cardId) ?? 0) + 1);
		}
		if (verdict === "wrong") {
			wrongs += 1;
			lastWrongAt = entry.reviewedAt;
			lastWrongMs = reviewedMs;
			lastWrongDay = dayNumber;
			cleanDays.clear();
		} else if (
			verdict === "exact" &&
			!entry.hints &&
			!entry.picked &&
			entry.rating >= 3 &&
			reviewedMs - lastWrongMs >= TWELVE_HOURS_MS &&
			dayNumber !== lastWrongDay
		) {
			cleanDays.add(dayNumber);
		}
	}

	let maxMemberLapses = 0;
	for (const member of members) {
		const adjusted = member.lapses - (neighborMisses?.get(member.id) ?? 0);
		if (adjusted > maxMemberLapses) maxMemberLapses = adjusted;
	}
	const misses = Math.max(wrongs, maxMemberLapses);
	if (misses < 2 || cleanDays.size >= 2) return null;
	const effectiveLastWrongAt = lastWrongAt || card.lastReview || card.createdAt;
	return {
		item: {
			id: card.id,
			slug: card.slug,
			lemma: card.lemma,
			gloss: card.gloss,
			lapses,
			wrongs: misses,
			lastWrongAt: effectiveLastWrongAt,
		},
		lastWrongMs: Date.parse(effectiveLastWrongAt) || 0,
	};
}

function buildSortedResult(hardBySlug: Map<string, { item: HardWord; lastWrongMs: number }>): HardWord[] {
	return [...hardBySlug.values()]
		.sort((left, right) => right.item.wrongs - left.item.wrongs || right.lastWrongMs - left.lastWrongMs)
		.map((entry) => entry.item);
}

function buildFullCache(
	cards: readonly ReviewCard[],
	log: readonly ReviewLogEntry[],
	cardsGeneration: number,
	logGeneration: number,
	langTag: string,
	tzOffset: number | undefined,
): HardWordsCacheEntry {
	const byId = new Map<string, ReviewCard>();
	const groups = new Map<string, SlugAccumulator>();
	for (const card of cards) {
		if (card.suspended) continue;
		byId.set(card.id, card);
		const existing = groups.get(card.slug);
		if (existing) {
			if (card.lapses > existing.lapses) existing.lapses = card.lapses;
			existing.members.push(card);
		} else {
			groups.set(card.slug, {
				card,
				members: [card],
				lapses: card.lapses,
				history: [],
				lastAtMs: -Infinity,
				sorted: true,
			});
		}
	}

	for (const entry of log) {
		const card = byId.get(entry.cardId);
		if (!card) continue;
		const group = groups.get(card.slug)!;
		const reviewedMs = Date.parse(entry.reviewedAt);
		if (Number.isFinite(reviewedMs)) {
			if (reviewedMs < group.lastAtMs) group.sorted = false;
			else group.lastAtMs = reviewedMs;
		}
		group.history.push(entry);
	}

	const hardBySlug = new Map<string, { item: HardWord; lastWrongMs: number }>();
	for (const [slug, group] of groups) {
		const evaluated = evaluateSlug(group, byId, langTag, tzOffset);
		if (evaluated) hardBySlug.set(slug, evaluated);
	}

	return {
		cardsGeneration,
		logGeneration,
		logCount: log.length,
		byId,
		groups,
		hardBySlug,
		result: buildSortedResult(hardBySlug),
	};
}

export function activeHardWords(opts: { tz?: number } = {}): HardWord[] {
	const langTag = activeLanguage().tag;
	const profile = activeProfile();
	const tzKey = opts.tz === undefined ? "local" : String(opts.tz);
	const cacheKey = `${profile}|${langTag}|${tzKey}`;

	const cardsSnapshot = reviewStore.readCardsSnapshot();
	const logSnapshot = reviewStore.readLogSnapshot();
	const existing = cache.get(cacheKey);

	if (
		existing &&
		existing.cardsGeneration === cardsSnapshot.generation &&
		existing.logGeneration === logSnapshot.generation
	) {
		return existing.result;
	}

	if (
		existing &&
		logSnapshot.entries.length > existing.logCount &&
		logSnapshot.entries.length - existing.logCount <= 8 &&
		existing.byId.size === cardsSnapshot.list.filter((card) => !card.suspended).length
	) {
		let canPatch = true;
		const affectedSlugs = new Set<string>();
		for (let index = existing.logCount; index < logSnapshot.entries.length; index++) {
			const entry = logSnapshot.entries[index]!;
			const freshCard = cardsSnapshot.cards[entry.cardId];
			const oldCard = existing.byId.get(entry.cardId);
			if (!freshCard || freshCard.suspended || !oldCard || freshCard.slug !== oldCard.slug) {
				canPatch = false;
				break;
			}
			existing.byId.set(freshCard.id, freshCard);
			const group = existing.groups.get(freshCard.slug);
			if (!group) {
				canPatch = false;
				break;
			}
			const memberIndex = group.members.findIndex((member) => member.id === freshCard.id);
			if (memberIndex >= 0) group.members[memberIndex] = freshCard;
			if (group.card.id === freshCard.id) group.card = freshCard;
			group.lapses = Math.max(...group.members.map((member) => member.lapses));
			const reviewedMs = Date.parse(entry.reviewedAt);
			if (Number.isFinite(reviewedMs)) {
				if (reviewedMs < group.lastAtMs) group.sorted = false;
				else group.lastAtMs = reviewedMs;
			}
			group.history.push(entry);
			affectedSlugs.add(freshCard.slug);
		}
		if (canPatch && affectedSlugs.size > 0) {
			for (const slug of affectedSlugs) {
				const group = existing.groups.get(slug)!;
				const evaluated = evaluateSlug(group, existing.byId, langTag, opts.tz);
				if (evaluated) existing.hardBySlug.set(slug, evaluated);
				else existing.hardBySlug.delete(slug);
			}
			existing.cardsGeneration = cardsSnapshot.generation;
			existing.logGeneration = logSnapshot.generation;
			existing.logCount = logSnapshot.entries.length;
			existing.result = buildSortedResult(existing.hardBySlug);
			return existing.result;
		}
	}

	const rebuilt = buildFullCache(
		cardsSnapshot.list,
		logSnapshot.entries,
		cardsSnapshot.generation,
		logSnapshot.generation,
		langTag,
		opts.tz,
	);
	cache.set(cacheKey, rebuilt);
	return rebuilt.result;
}
