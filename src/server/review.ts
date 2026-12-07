/**
 * Spaced review service — the cloze deck behind /review and
 * /api/review. Mints cards from the lexicon (agent/lexicon.ts) in
 * frequency order, a daily budget of new ones, and schedules every answer
 * with FSRS (core/fsrs.ts). Persistence: src/store/review.ts.
 */

import { activeProfile } from "../../config.ts";
import { processWide } from "../core/process-wide.ts";
import { fastLower, loadLexicon } from "../agent/lexicon.ts";
import { compareAnswer, foldDiacritics } from "../core/language.ts";
import { activeLanguage } from "./active-language.ts";
import { nextDue, previewIntervals, review, type Rating } from "../core/fsrs.ts";
import { caseOfUnit, classifyExample, describeForm, shortGloss, triggerOf } from "../core/lesson.ts";
import { knownForms } from "../core/form-slip.ts";
import { grammarWord } from "../core/reading.ts";
import { missReason, missWordOf, startsQuestion, type MissReason, type MissWord } from "../core/review-miss.ts";
import { languageReference } from "../agent/language-reference.ts";
import { knownWords } from "./reading.ts";
import {
	ASSUMED_KNOWN,
	blankAround,
	blankAtSpans,
	blankFromSpans,
	blankSizeFor,
	dayKey,
	dueCards,
	entryLemma,
	lexiconOrder,
	mintCard,
	pickClozeExample,
	ratingCeiling,
	ratingFor,
	targetWordOf,
	type Blank,
	type LexiconEntry,
	type ReviewCard,
	type ReviewHelp,
	type ReviewLogEntry,
	type ReviewSettings,
	type Span,
	type WordStrength,
} from "../core/review.ts";
import { reviewStore } from "../store/review.ts";
import { progressStore } from "../store/progress.ts";
import { flagWeak, tallyWeak, WEAK_REVIEW_LAPSES } from "../core/weak-spots.ts";
import { firstTryOf, recordFirstTry } from "../core/first-try.ts";
import { noteReviewMixup } from "./mixups.ts";
import { aiStatus } from "./ai-status.ts";
import { cachedMissNote, ensureMissNote } from "./miss-note.ts";
import { enoughEvidence, missNoteEvidence } from "../core/miss-note.ts";
import { activeHardWords } from "./hard-words.ts";
import { shouldUnmarkKnownWord } from "../core/known-word-review.ts";
import { knownWordStore } from "../store/known-words.ts";

const DAY_MS = 86_400_000;
const INFLECTING_CATEGORIES = new Set(["Nouns", "Verbs", "Adjectives"]);
const tag = () => activeLanguage().tag;

const orderedByProfile = processWide("review.ordered", () => new Map<string, LexiconEntry[]>());
const orderedByCatByProfile = processWide("review.orderedByCat", () => new Map<string, Map<string, LexiconEntry[]>>());
const dueMsCache = processWide("review.dueMs", () => new WeakMap<ReviewCard, number>());
const stabilityCache = processWide(
	"review.stabilityBySlug",
	() => new Map<string, { generation: number; map: Map<string, number> }>(),
);
const reviewStatusCache = processWide(
	"review.statusCache",
	() =>
		new Map<
			string,
			{
				cardsGeneration: number;
				logGeneration: number;
				metaGeneration: number;
				knownGeneration: number;
				nextDueBoundaryMs: number;
				status: ReviewStatus;
			}
		>(),
);

function dueMsOf(card: ReviewCard): number {
	let parsed = dueMsCache.get(card);
	if (parsed === undefined) {
		parsed = Date.parse(card.due);
		dueMsCache.set(card, parsed);
	}
	return parsed;
}

function orderedLexicon(): LexiconEntry[] {
	const profile = activeProfile();
	const hit = orderedByProfile.get(profile);
	if (hit) return hit;
	const lexicon = loadLexicon();
	const list = lexicon ? [...lexicon.entries].sort(lexiconOrder) : [];
	orderedByProfile.set(profile, list);
	return list;
}

function orderedCategoryPool(category: string | undefined): LexiconEntry[] {
	const profile = activeProfile();
	let byCategory = orderedByCatByProfile.get(profile);
	if (!byCategory) {
		byCategory = new Map();
		for (const entry of orderedLexicon()) {
			const bucket = byCategory.get(entry.cat);
			if (bucket) bucket.push(entry);
			else byCategory.set(entry.cat, [entry]);
		}
		orderedByCatByProfile.set(profile, byCategory);
	}
	return category ? (byCategory.get(category) ?? []) : [];
}

/** Parse the lexicon and sort the deck order now, so the first card does not pay for it. */
export function warmLexicon(): void {
	orderedLexicon();
}

/** Mint the next unseen word's best sentence. Words already in the deck
 *  (any example) are skipped: one card per word until it is learned. */
function mintNext(cards: Record<string, ReviewCard>, now: Date, preferSlugs: string[] = []): ReviewCard | undefined {
	const have = new Set(Object.values(cards).map((c) => c.slug));
	const lexicon = loadLexicon();
	const candidates = [
		...preferSlugs.map((s) => lexicon?.bySlug.get(s)).filter((e): e is LexiconEntry => !!e),
		...orderedLexicon(),
	];
	for (const entry of candidates) {
		if (have.has(entry.slug)) continue;
		const idx = pickClozeExample(entry);
		if (idx === undefined) continue;
		const card = mintCard(entry, idx, now);
		if (card) return card;
	}
	return undefined;
}

interface ReviewPrompt {
	card: ReviewCard;
	/** The sentence around and between the gaps (one more piece than gaps). */
	pieces: string[];
	/** The hidden words in sentence order: the card's word, and other words of the sentence when the card hides several. */
	gaps: string[];
	/** What is graded: the gaps joined by spaces. */
	answer: string;
	/** Words the blank hides, and which of them is the card's word. */
	words: number;
	target: number;
	/** Where the gaps sit in the sentence; the answer sends them back, so it is graded against the blank that was on screen. */
	spans: Span[];
	/** Days each rating would schedule — the button labels. */
	intervals: Record<Rating, number>;
	/** Four choices including the answer, for multiple-choice mode. */
	options: string[];
	/** The word's facts for the verdict chips (see the lesson footer). */
	rank?: number;
	cat?: string;
	form?: string;
	/** Where the sentence comes from: the dictionary's own curated text or Tatoeba. */
	sentenceSource?: string;
}

export interface AnsweredLine {
	cardId: string;
	reviewedAt: string;
	pieces: string[];
	gaps: string[];
	translation: string;
	rating: Rating;
	verdict: ReviewLogEntry["verdict"];
	helped: boolean;
}

export const ANSWERED_LINES = 30;

interface ReviewStatus {
	profile: string;
	available: boolean;
	counts: {
		due: number;
		learning: number;
		newToday: number;
		newLeft: number;
		total: number;
		reviewedToday: number;
		cardsToday: number;
		dueUntouched: number;
		pendingNew: number;
		dueLater: number;
	};
	settings: ReviewSettings;
	next: ReviewPrompt | null;
	upcomingSentences?: string[];
	answered: AnsweredLine[];
	knownRemovals: Array<{ slug: string; lemma: string; at: string }>;
	leeches: Array<{ id: string; slug: string; lemma: string; gloss: string; lapses: number; wrongs: number }>;
}

function distractors(card: ReviewCard): string[] {
	const lexicon = loadLexicon();
	const entry = lexicon?.bySlug.get(card.slug);
	const langTag = tag();
	const categoryPool = orderedCategoryPool(entry?.cat);
	const targetRank = entry?.rank ?? 0;
	let at = categoryPool.length;
	for (let index = 0; index < categoryPool.length; index++) {
		if ((categoryPool[index]!.rank ?? 1e9) >= targetRank) {
			at = index;
			break;
		}
	}
	const window = categoryPool.slice(Math.max(0, at - 40), at + 41).filter((candidate) => candidate.slug !== card.slug);
	const seen = new Set([fastLower(card.answer, langTag)]);
	const picks: string[] = [];
	const capital = card.answer.charAt(0) === card.answer.charAt(0).toLocaleUpperCase(langTag);
	const folded = new Set([foldDiacritics(fastLower(card.answer, langTag))]);
	const own = [
		...new Set([...(entry?.forms ?? []), ...(entry?.declension?.singular ?? []), ...(entry?.declension?.plural ?? [])]),
	];
	for (const form of own.sort((left, right) => hash(left + card.id) - hash(right + card.id))) {
		const lowered = fastLower(form, langTag);
		const foldedKey = foldDiacritics(lowered);
		if (!form.trim() || /\s/.test(form) || seen.has(lowered) || folded.has(foldedKey)) continue;
		seen.add(lowered);
		folded.add(foldedKey);
		picks.push(capital ? form.charAt(0).toLocaleUpperCase(langTag) + form.slice(1) : lowered);
		if (picks.length === 3) break;
	}
	const ending = fastLower(card.answer.slice(-2), langTag);
	const scored = window
		.flatMap((candidate) =>
			candidate.examples
				.filter((example) => example.cloze && !example.rejected)
				.map((example) => example.cloze!.answer),
		)
		.map((answer) => ({ answer, score: fastLower(answer, langTag).endsWith(ending) ? 0 : 1 }))
		.sort((left, right) => left.score - right.score || hash(left.answer + card.id) - hash(right.answer + card.id));
	for (const { answer } of scored) {
		if (picks.length >= 3) break;
		const lowered = fastLower(answer, langTag);
		if (seen.has(lowered)) continue;
		seen.add(lowered);
		picks.push(capital ? answer.charAt(0).toLocaleUpperCase(langTag) + answer.slice(1) : lowered);
		if (picks.length === 3) break;
	}
	const options = [card.answer, ...picks];
	return options.sort((left, right) => hash(left + card.id) - hash(right + card.id));
}

function hash(s: string): number {
	let h = 2166136261;
	for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
	return h >>> 0;
}

function stabilityMapFor(cards: Readonly<Record<string, ReviewCard>>, generation?: number): Map<string, number> {
	const profile = activeProfile();
	if (generation !== undefined) {
		const cached = stabilityCache.get(profile);
		if (cached && cached.generation === generation) return cached.map;
	}
	const stabilityBySlug = new Map<string, number>();
	for (const card of Object.values(cards)) {
		if (!card.suspended) {
			const stability = card.state === "review" ? (card.memory?.stability ?? 0) : 0;
			const previous = stabilityBySlug.get(card.slug) ?? 0;
			if (stability > previous || !stabilityBySlug.has(card.slug)) {
				stabilityBySlug.set(card.slug, Math.max(previous, stability));
			}
		}
	}
	if (generation !== undefined) {
		stabilityCache.set(profile, { generation, map: stabilityBySlug });
	}
	return stabilityBySlug;
}

function wordStrength(cards: Readonly<Record<string, ReviewCard>>, cardsGeneration?: number): WordStrength {
	const stabilityBySlug = stabilityMapFor(cards, cardsGeneration);
	const lexicon = loadLexicon();
	const assumed = knownWords(lexicon).known;
	const langTag = tag();
	return (word) => {
		const entries = lexicon?.byForm.get(fastLower(word, langTag)) ?? [];
		let maxStability = -1;
		for (const entry of entries) {
			const stability = stabilityBySlug.get(entry.slug);
			if (stability !== undefined && stability > maxStability) maxStability = stability;
		}
		if (maxStability >= 0) return maxStability;
		return entries.some((entry) => assumed.has(entry.slug)) ? ASSUMED_KNOWN : undefined;
	};
}

export function spansOf(raw: unknown): Span[] | undefined {
	if (!Array.isArray(raw)) return undefined;
	const spans = raw.filter(
		(pair): pair is Span =>
			Array.isArray(pair) && pair.length === 2 && pair.every((value) => Number.isInteger(value) && value >= 0),
	);
	return spans.length === raw.length ? spans : undefined;
}

export function blankOf(
	card: ReviewCard,
	spans?: readonly Span[],
	cards?: Readonly<Record<string, ReviewCard>>,
	cardsGeneration?: number,
): Blank {
	const shown = card.state === "new" ? undefined : blankAtSpans(card, spans);
	if (shown) return shown;
	const blankWords = blankSizeFor(card);
	if (blankWords <= 1) {
		const own: Span = [card.at, card.at + card.answer.length];
		return blankFromSpans(card.sentence, [own], 0);
	}
	const snapshot = cards ? undefined : reviewStore.readCardsSnapshot();
	const effectiveCards = cards ?? snapshot!.cards;
	const effectiveGeneration = cards ? cardsGeneration : snapshot!.generation;
	return blankAround(
		card,
		blankWords,
		hash(`${card.id}:${card.reps}`),
		wordStrength(effectiveCards, effectiveGeneration),
	);
}

/** The blank an answer in the log was given to. A line logged before spans were kept, or one whose sentence has changed since, shows the card's word alone. */
function loggedBlank(card: ReviewCard, spans: Span[] | undefined): Blank {
	const own: Span = [card.at, card.at + card.answer.length];
	const target = spans?.findIndex(([from, to]) => from === own[0] && to === own[1]) ?? -1;
	const ordered =
		!!spans &&
		spans.every(([from, to], i) => from < to && to <= card.sentence.length && (i === 0 || spans[i - 1]![1] <= from));
	return target >= 0 && ordered
		? blankFromSpans(card.sentence, spans!, target)
		: blankFromSpans(card.sentence, [own], 0);
}

function prompt(
	card: ReviewCard,
	now: Date,
	settings: ReviewSettings,
	cards: Readonly<Record<string, ReviewCard>>,
	cardsGeneration?: number,
): ReviewPrompt {
	const elapsed = card.lastReview ? (now.getTime() - Date.parse(card.lastReview)) / DAY_MS : 0;
	const entry = loadLexicon()?.bySlug.get(card.slug);
	const unit = entry
		? classifyExample(entry, { sk: card.sentence, cloze: { answer: card.answer, at: card.at } })
		: null;
	const form = entry && unit ? describeForm(entry, card.answer, unit) : undefined;
	const sentenceSource = entry?.examples[Number(card.id.split("#")[1])]?.src;
	const blank = blankOf(card, undefined, cards, cardsGeneration);
	return {
		card,
		pieces: blank.pieces,
		gaps: blank.gaps,
		answer: blank.answer,
		words: blank.words,
		target: blank.target,
		spans: blank.spans,
		intervals: previewIntervals(card.memory, elapsed, { retention: settings.retention }),
		options: distractors(card),
		...(entry?.rank !== undefined ? { rank: entry.rank } : {}),
		...(entry?.cat ? { cat: entry.cat } : {}),
		...(form ? { form } : {}),
		...(sentenceSource ? { sentenceSource } : {}),
	};
}

function reviewedOn(
	today: string,
	now: Date,
	deck: Readonly<Record<string, ReviewCard>>,
	log: readonly ReviewLogEntry[],
	tzOffset?: number,
): { answers: number; cards: Set<string>; lines: AnsweredLine[] } {
	const floor = now.getTime() - 2 * DAY_MS;
	let answers = 0;
	const cards = new Set<string>();
	const lines: AnsweredLine[] = [];
	for (let index = log.length - 1; index >= 0; index--) {
		const entry = log[index]!;
		const at = Date.parse(entry.reviewedAt ?? "");
		if (Number.isNaN(at)) continue;
		if (at < floor) break;
		if (dayKey(new Date(at), tzOffset) !== today) continue;
		answers += 1;
		cards.add(entry.cardId);
		const card = deck[entry.cardId];
		if (card && lines.length < ANSWERED_LINES) {
			const { pieces, gaps } = loggedBlank(card, entry.spans);
			lines.push({
				cardId: card.id,
				reviewedAt: entry.reviewedAt,
				pieces,
				gaps,
				translation: card.translation,
				rating: entry.rating,
				verdict: entry.verdict,
				helped: !!entry.hints || !!entry.picked,
			});
		}
	}
	return { answers, cards, lines };
}

export function reviewStatus(
	now = new Date(),
	tzOffset?: number,
	opts: { mint?: boolean; baseline?: boolean } = {},
): ReviewStatus {
	const profile = activeProfile();
	const today = dayKey(now, tzOffset);
	const cardsSnapshot = reviewStore.readCardsSnapshot();
	const metaSnapshot = reviewStore.readMetaSnapshot();
	const logSnapshot = reviewStore.readLogSummarySnapshot(now.getTime() - 2 * DAY_MS);
	const knownSnapshot = knownWordStore.readSnapshot();
	const nowMs = now.getTime();
	const tzKey = tzOffset === undefined ? "local" : String(tzOffset);
	const cacheKey = `${profile}|${today}|${tzKey}|${opts.mint !== false ? "mint" : "peek"}|${opts.baseline ? "baseline" : ""}`;
	const cached = reviewStatusCache.get(cacheKey);
	if (
		cached &&
		cached.cardsGeneration === cardsSnapshot.generation &&
		cached.logGeneration === logSnapshot.generation &&
		cached.metaGeneration === metaSnapshot.generation &&
		cached.knownGeneration === knownSnapshot.generation &&
		nowMs < cached.nextDueBoundaryMs
	) {
		return cached.status;
	}

	const cards = cardsSnapshot.cards;
	const meta = metaSnapshot.meta;
	const introduced = meta.introduced[today] ?? 0;
	const list = cardsSnapshot.list;
	const due: ReviewCard[] = [];
	let nextDueBoundaryMs = Infinity;
	let pendingNew = 0;
	let firstPendingNew: ReviewCard | undefined;
	for (const card of list) {
		if (card.suspended) continue;
		if (card.state === "new") {
			pendingNew += 1;
			if (!firstPendingNew) firstPendingNew = card;
			continue;
		}
		const dueAt = dueMsOf(card);
		if (dueAt <= nowMs) {
			due.push(card);
		} else if (dueAt < nextDueBoundaryMs) {
			nextDueBoundaryMs = dueAt;
		}
	}
	due.sort((left, right) =>
		left.state === right.state ? dueMsOf(left) - dueMsOf(right) : left.state === "learning" ? -1 : 1,
	);

	const answeredToday = reviewedOn(today, now, cards, logSnapshot.recentEntries, tzOffset);
	const endOfDay = Date.parse(`${today}T00:00:00Z`) + (tzOffset ?? now.getTimezoneOffset()) * 60_000 + DAY_MS;
	const reviewedToday = answeredToday.answers;
	const marked = knownSnapshot.slugSet;
	const knownRemovals: Array<{ slug: string; lemma: string; at: string }> = [];
	for (const [slug, removal] of logSnapshot.knownRemovals) {
		if (!marked.has(slug)) knownRemovals.push(removal);
	}

	const orderedDue = opts.baseline
		? [...due].sort(
				(left, right) =>
					(right.memory?.stability ?? 0) - (left.memory?.stability ?? 0) || dueMsOf(left) - dueMsOf(right),
			)
		: due;
	let next: ReviewCard | undefined = orderedDue[0] ?? firstPendingNew;
	let finalCards: Readonly<Record<string, ReviewCard>> = cards;
	let finalCardsGeneration = cardsSnapshot.generation;
	let finalMeta = meta;
	let finalTotal = list.length;

	if (!next && opts.mint !== false && introduced < meta.settings.newPerDay) {
		const mutableCards = reviewStore.readCards();
		const minted = mintNext(mutableCards, now);
		if (minted) {
			mutableCards[minted.id] = minted;
			reviewStore.writeCards(mutableCards);
			const nextMeta = reviewStore.readMeta();
			nextMeta.introduced[today] = introduced + 1;
			reviewStore.writeMeta(nextMeta);
			next = minted;
			pendingNew += 1;
			finalTotal += 1;
			const updatedCards = reviewStore.readCardsSnapshot();
			finalCards = updatedCards.cards;
			finalCardsGeneration = updatedCards.generation;
			finalMeta = nextMeta;
		}
	}

	let dueReviewCount = 0;
	let learningCount = 0;
	let dueUntouched = 0;
	for (const card of due) {
		if (card.state === "review") dueReviewCount += 1;
		else if (card.state === "learning") learningCount += 1;
		if (!answeredToday.cards.has(card.id)) dueUntouched += 1;
	}
	let dueLater = 0;
	for (const card of list) {
		if (card.suspended || card.state === "new" || answeredToday.cards.has(card.id)) continue;
		const dueAt = dueMsOf(card);
		if (dueAt > nowMs && dueAt < endOfDay) dueLater += 1;
	}

	const upcomingSentences: string[] = [];
	if (next) {
		const seenUpcoming = new Set<string>([next.id]);
		for (const candidate of orderedDue) {
			if (upcomingSentences.length >= 3) break;
			if (seenUpcoming.has(candidate.id)) continue;
			seenUpcoming.add(candidate.id);
			upcomingSentences.push(candidate.sentence);
		}
		if (upcomingSentences.length < 3) {
			for (const candidate of list) {
				if (upcomingSentences.length >= 3) break;
				if (candidate.suspended || candidate.state !== "new" || seenUpcoming.has(candidate.id)) continue;
				seenUpcoming.add(candidate.id);
				upcomingSentences.push(candidate.sentence);
			}
		}
	}

	const status: ReviewStatus = {
		profile,
		available: orderedLexicon().length > 0,
		counts: {
			due: dueReviewCount,
			learning: learningCount,
			newToday: finalMeta.introduced[today] ?? 0,
			newLeft: Math.max(0, finalMeta.settings.newPerDay - (finalMeta.introduced[today] ?? 0)),
			total: finalTotal,
			reviewedToday,
			cardsToday: answeredToday.cards.size,
			dueUntouched,
			pendingNew,
			dueLater,
		},
		settings: finalMeta.settings,
		next: next ? prompt(next, now, finalMeta.settings, finalCards, finalCardsGeneration) : null,
		...(upcomingSentences.length > 0 ? { upcomingSentences } : {}),
		answered: answeredToday.lines,
		knownRemovals,
		leeches: activeHardWords({ tz: tzOffset })
			.slice(0, 10)
			.map(({ id, slug, lemma, gloss, lapses, wrongs }) => ({ id, slug, lemma, gloss, lapses, wrongs })),
	};

	if (finalCardsGeneration === cardsSnapshot.generation) {
		reviewStatusCache.set(cacheKey, {
			cardsGeneration: cardsSnapshot.generation,
			logGeneration: logSnapshot.generation,
			metaGeneration: metaSnapshot.generation,
			knownGeneration: knownSnapshot.generation,
			nextDueBoundaryMs: Math.min(nextDueBoundaryMs, nowMs + 60_000),
			status,
		});
	}
	return status;
}

interface ReviewAnswer {
	cardId: string;
	given: string;
	ms?: number;
	rating?: Rating;
	hints?: number;
	picked?: boolean;
	spans?: Span[];
}

interface ReviewOutcome {
	verdict: "exact" | "accents" | "wrong";
	rating: Rating;
	card: ReviewCard;
}

export function answerReview(input: ReviewAnswer, now = new Date()): ReviewOutcome {
	const cardsSnapshot = reviewStore.readCardsSnapshot();
	const card = cardsSnapshot.cards[input.cardId];
	if (!card) throw new Error(`unknown card ${input.cardId}`);
	const meta = reviewStore.readMetaSnapshot().meta;
	const blank = blankOf(card, input.spans, cardsSnapshot.cards, cardsSnapshot.generation);
	const verdict = compareAnswer(blank.answer, input.given, tag());
	const word = targetWordOf(blank, input.given);
	const wordVerdict = blank.words > 1 ? compareAnswer(card.answer, word, tag()) : verdict;
	const help: ReviewHelp = {
		...(input.hints ? { hints: input.hints } : {}),
		...(input.picked ? { picked: true } : {}),
	};
	const rating = Math.min(input.rating ?? ratingFor(verdict, input.ms, help), ratingCeiling(verdict, help)) as Rating;
	const elapsedDays = card.lastReview ? (now.getTime() - Date.parse(card.lastReview)) / DAY_MS : 0;
	const memory = review(card.memory, rating, elapsedDays);
	const updated: ReviewCard = {
		...card,
		memory,
		state: rating === 1 ? "learning" : "review",
		due: nextDue(now, memory, rating, { retention: meta.settings.retention }).toISOString(),
		reps: card.reps + 1,
		lapses: card.lapses + (rating === 1 && card.state === "review" ? 1 : 0),
		lastReview: now.toISOString(),
	};
	const nextSnapshot = reviewStore.updateCard(updated);
	noteWeakForm(updated, rating, now, wordVerdict === "wrong");
	noteReviewMixup(card, word, wordVerdict, input.hints, now);
	const form = noteFirstTry(card, input, word, wordVerdict);
	const entry: ReviewLogEntry = {
		cardId: card.id,
		rating,
		given: input.given,
		verdict,
		elapsedDays,
		reviewedAt: now.toISOString(),
		...(input.ms !== undefined ? { ms: input.ms } : {}),
		...(input.hints ? { hints: input.hints } : {}),
		...(input.picked ? { picked: true } : {}),
		...(blank.words > 1 ? { words: blank.words, spans: blank.spans } : {}),
		...form,
	};
	const markedAt = knownWordStore.readSnapshot().file.words[card.slug]?.at;
	if (
		markedAt &&
		wordVerdict === "wrong" &&
		!input.hints &&
		!input.picked &&
		shouldUnmarkKnownWord(nextSnapshot.list, [...reviewStore.readLog(), entry], card.slug, markedAt, now, tag())
	) {
		entry.knownRemoved = { slug: card.slug, lemma: card.lemma };
	}
	reviewStore.appendLog(entry);
	if (entry.knownRemoved) knownWordStore.set(card.slug, card.lemma, false, now);
	return { verdict, rating, card: updated };
}

export function reviewMiss(cardId: string, givenAnswer: string, spans?: Span[]): MissReason | null {
	return missOf(cardId, givenAnswer, spans)?.reason ?? null;
}

export async function reviewMissWithNote(
	cardId: string,
	givenAnswer: string,
	spans?: Span[],
): Promise<MissReason | null> {
	const miss = missOf(cardId, givenAnswer, spans);
	if (!miss?.reason.other?.notePending || !miss.entry || !miss.otherEntry) return miss?.reason ?? null;
	await ensureMissNote(miss.entry, miss.otherEntry);
	const after = reviewMiss(cardId, givenAnswer, spans);
	if (!after?.other?.notePending) return after;
	const { notePending: _unwritten, ...other } = after.other;
	return { ...after, other };
}

type MissTarget = Pick<ReviewCard, "slug" | "lemma" | "gloss" | "sentence" | "answer" | "at">;

/** The gap a wrong answer is explained on: the card's own word when it is
 *  the one missed, otherwise the first other hidden word typed wrong, as
 *  the dictionary's commonest entry with that form. */
const slovakGrammarWord = (form: string) => (tag().startsWith("sk") ? grammarWord(form) : undefined);

function missedGap(
	card: ReviewCard,
	blank: Blank,
	givenAnswer: string,
	lexicon: ReturnType<typeof loadLexicon>,
): { card: MissTarget; given: string } | null {
	const typed = givenAnswer.trim().split(/\s+/);
	if (blank.words <= 1 || typed.length !== blank.words) return { card, given: targetWordOf(blank, givenAnswer) };
	const wrong = (i: number) => compareAnswer(blank.gaps[i]!, typed[i]!, tag()) === "wrong";
	if (wrong(blank.target)) return { card, given: typed[blank.target]! };
	const gap = blank.gaps.findIndex((_, i) => i !== blank.target && wrong(i));
	if (gap < 0) return null;
	const answer = blank.gaps[gap]!;
	const commonerFirst = (a: LexiconEntry, b: LexiconEntry) => (a.rank ?? Infinity) - (b.rank ?? Infinity);
	const entry = [...(lexicon?.byForm.get(answer.toLocaleLowerCase(tag())) ?? [])].sort(commonerFirst)[0];
	const grammar = entry ? undefined : slovakGrammarWord(answer);
	const lemma = entry ? entryLemma(entry) : (grammar?.lemma ?? answer.toLocaleLowerCase(tag()));
	return {
		card: {
			slug: entry?.slug ?? "",
			lemma,
			gloss: entry ? shortGloss(entry.en) : (grammar?.gloss ?? ""),
			sentence: card.sentence,
			answer,
			at: blank.spans[gap]![0],
		},
		given: typed[gap]!,
	};
}

function missOf(
	cardId: string,
	givenAnswer: string,
	spans?: Span[],
): { reason: MissReason; entry?: LexiconEntry; otherEntry?: LexiconEntry } | null {
	const reviewCard = reviewStore.readCards()[cardId];
	if (!reviewCard) return null;
	const lexicon = loadLexicon();
	const missed = missedGap(reviewCard, blankOf(reviewCard, spans), givenAnswer, lexicon);
	if (!missed) return null;
	const { card, given } = missed;
	const entry = lexicon?.bySlug.get(card.slug);
	const unit = entry
		? classifyExample(entry, { sk: card.sentence, cloze: { answer: card.answer, at: card.at } })
		: null;
	const word = given.trim().toLocaleLowerCase(tag());
	const matches = word ? (lexicon?.byForm.get(word) ?? lexicon?.byFolded.get(foldDiacritics(word)) ?? []) : [];
	const samePartOfSpeechFirst = (a: LexiconEntry, b: LexiconEntry) =>
		Number(b.cat === entry?.cat) - Number(a.cat === entry?.cat);
	const commonerFirst = (a: LexiconEntry, b: LexiconEntry) => (a.rank ?? Infinity) - (b.rank ?? Infinity);
	const ranked = matches
		.filter((e) => e.slug !== card.slug)
		.map((e) => ({ e, isLemma: foldDiacritics(entryLemma(e).toLocaleLowerCase(tag())) === foldDiacritics(word) }))
		.sort(
			(a, b) => samePartOfSpeechFirst(a.e, b.e) || Number(b.isLemma) - Number(a.isLemma) || commonerFirst(a.e, b.e),
		);
	const aiReady = ranked.length > 0 && aiStatus().ready;
	const reference = languageReference(activeLanguage().id, tag());
	const rankedEntriesOfGiven: MissWord[] = ranked.map(({ e, isLemma }) => {
		const cached = entry ? cachedMissNote(entry, e) : undefined;
		const noteCanBeWritten = !cached && aiReady && !!entry && enoughEvidence(missNoteEvidence(entry, e, tag()));
		return missWordOf(
			{ slug: card.slug, lemma: card.lemma, entry },
			e,
			{
				typed: word,
				isLemma,
				language: activeLanguage().id,
				reference,
				...(cached?.status === "kept" ? { note: cached.note } : {}),
				noteCanBeWritten,
			},
			tag(),
		);
	});
	const givenGrammar = ranked.length === 0 && word ? slovakGrammarWord(word) : undefined;
	if (givenGrammar)
		rankedEntriesOfGiven.push({
			lemma: givenGrammar.lemma,
			gloss: givenGrammar.gloss,
			isLemma: givenGrammar.lemma === word,
		});
	const form = entry && unit ? describeForm(entry, card.answer, unit) : undefined;
	const trigger = unit && unit !== "words" ? triggerOf(card.sentence, card.at, unit) : undefined;
	const forms = entry ? knownForms(entry) : [];
	const neededCase = unit ? caseOfUnit(unit) : undefined;
	const reason = missReason(
		{
			answer: card.answer,
			lemma: card.lemma,
			gloss: entry ? shortGloss(entry.en) : card.gloss,
			given,
			forms,
			inflects: !entry || forms.length > 0 || INFLECTING_CATEGORIES.has(entry.cat),
			asks: startsQuestion(card.sentence, card.answer, tag()),
			form,
			trigger,
			...(entry?.declension ? { declension: entry.declension } : {}),
			...(neededCase ? { neededCase } : {}),
			isNoun: entry?.cat === "Nouns",
			rankedEntriesOfGiven,
		},
		tag(),
	);
	if (!reason) return null;
	reason.answer = card.answer;
	reason.given = given;
	const otherEntry = reason.other ? ranked[rankedEntriesOfGiven.indexOf(reason.other)]?.e : undefined;
	return { reason, ...(entry ? { entry } : {}), ...(otherEntry ? { otherEntry } : {}) };
}

/** A review answer as a first try (src/core/first-try.ts) on the drill its
 *  sentence practices, unless a hint came before the answer. Returns what
 *  the log keeps of it: the drill, the word's gender and a counted slip. A
 *  card with no drill (plain vocabulary) counts toward nothing. */
function noteFirstTry(
	card: ReviewCard,
	input: ReviewAnswer,
	given: string,
	verdict: ReviewLogEntry["verdict"],
): Pick<ReviewLogEntry, "unit" | "gender" | "slip"> {
	const entry = loadLexicon()?.bySlug.get(card.slug);
	const unit = entry
		? classifyExample(entry, { sk: card.sentence, cloze: { answer: card.answer, at: card.at } })
		: null;
	if (!entry || !unit) return {};
	const count = firstTryOf(
		{
			kind: input.picked ? "choose" : "type",
			unit,
			answer: card.answer,
			entry,
			first: { given, verdict, ...(input.hints ? { peeked: true } : {}) },
		},
		tag(),
	);
	try {
		if (count) {
			const p = progressStore.read();
			p.units[count.unit] = recordFirstTry(p.units[count.unit] ?? { lessons: 0, reps: 0, correct: 0 }, count);
			progressStore.write(p);
		}
	} catch (err) {
		console.warn("[review] could not record the first try:", err instanceof Error ? err.message : err);
	}
	return { unit, ...(entry.gender ? { gender: entry.gender } : {}), ...(count?.slip ? { slip: count.slip } : {}) };
}

/** The weak-spots record (src/core/weak-spots.ts): a card whose cloze is
 *  a grammar form counts its answer against that unit, and a card that
 *  keeps lapsing flags the unit. Words with no form (plain vocabulary)
 *  stay the deck's business. */
function noteWeakForm(card: ReviewCard, rating: Rating, now: Date, formMissed = rating === 1): void {
	const entry = loadLexicon()?.bySlug.get(card.slug);
	const unit = entry
		? classifyExample(entry, { sk: card.sentence, cloze: { answer: card.answer, at: card.at } })
		: null;
	if (!unit || unit === "words") return;
	try {
		const snapshot = progressStore.readSnapshot().record;
		const existingWeak = snapshot.weak ?? {};
		const miss = formMissed;
		let weak = tallyWeak(existingWeak, unit, miss ? 0 : 1, miss ? 1 : 0, now).weak;
		if (miss && !weak[unit] && card.lapses >= WEAK_REVIEW_LAPSES) {
			weak = flagWeak(weak, unit, "review", `${card.lemma} missed repeatedly (${card.answer}, ×${card.lapses})`, now);
		}
		if (weak !== existingWeak) {
			const progress = progressStore.read();
			progress.weak = weak;
			progressStore.write(progress);
		}
	} catch (error) {
		console.warn("[review] could not update the weak spots:", error instanceof Error ? error.message : error);
	}
}

export function suspendCard(cardId: string, suspended = true): void {
	const cards = reviewStore.readCards();
	if (!cards[cardId]) return;
	cards[cardId] = { ...cards[cardId], suspended };
	reviewStore.writeCards(cards);
}

export function updateReviewSettings(patch: Partial<ReviewSettings>): ReviewSettings {
	const meta = reviewStore.readMeta();
	const next: ReviewSettings = { ...meta.settings };
	if (typeof patch.newPerDay === "number" && Number.isFinite(patch.newPerDay))
		next.newPerDay = Math.max(0, Math.min(100, Math.round(patch.newPerDay)));
	if (typeof patch.retention === "number" && Number.isFinite(patch.retention))
		next.retention = Math.max(0.7, Math.min(0.97, patch.retention));
	reviewStore.writeMeta({ ...meta, settings: next });
	return next;
}

/** Queue specific words (the tutor taught them) ahead of the frequency
 *  order. Returns the slugs actually added. Not counted against the daily
 *  new-card budget: the learner just met these words. */
export function enqueueWords(slugs: string[], now = new Date()): string[] {
	const cards = reviewStore.readCards();
	const added: string[] = [];
	for (const slug of slugs) {
		const card = mintNext(cards, now, [slug]);
		if (card && card.slug === slug) {
			cards[card.id] = card;
			added.push(slug);
		}
	}
	if (added.length) reviewStore.writeCards(cards);
	return added;
}

export function reviewDigest(now = new Date()): string {
	const list = Object.values(reviewStore.readCards());
	if (list.length === 0) return "The learner has not started spaced review yet.";
	const due = dueCards(list, now).length;
	const learned = list.filter((c) => c.state === "review" && (c.memory?.stability ?? 0) >= 7).length;
	const hardwords = activeHardWords().slice(0, 12);
	return [
		`Spaced review: ${list.length} words in the deck, ${learned} stable for a week or more, ${due} due now.`,
		hardwords.length
			? `Words you keep missing: ${hardwords.map((c) => `${c.lemma} "${c.gloss}" ×${c.wrongs}`).join("; ")}.`
			: "No words are repeatedly missed.",
	].join("\n");
}
