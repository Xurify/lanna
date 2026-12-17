import { activeProfile, shownProfiles, withProfile, type LanguageProfile } from "../../config.ts";
import { loadLexicon } from "../agent/lexicon.ts";
import {
	compareAlarmCandidates,
	compareAnswer,
	dueCards,
	isUnitId,
	sentenceWordCount,
	type AlarmCandidateMeta,
	type AnswerVerdict,
	type LanguageInfo,
	type MissReason,
	type Span,
	type UnitId,
} from "../core/index.ts";
import { progressStore } from "../store/progress.ts";
import { reviewStore } from "../store/review.ts";
import { activeLanguage } from "./active-language.ts";
import { activeHardWords } from "./hard-words.ts";
import { blitzFor, recordLesson, recordReviewXp, type RepResult } from "./lesson.ts";
import { answerReview, blankOf, reviewMiss, reviewStatus, sentenceMiss, spansOf } from "./review.ts";

interface AlarmDrillItem {
	id: string;
	source: "review" | "blitz";
	languageId: string;
	cardId?: string;
	unit?: UnitId;
	slug: string;
	lemma: string;
	gloss: string;
	sentence: string;
	translation: string;
	pieces: string[];
	gaps: string[];
	answer: string;
	alternatives?: readonly string[];
	spans?: Span[];
	form?: string;
}

interface AlarmDrillPayload {
	languageId: string;
	languageName: string;
	languageEndonym: string;
	languageCode: string;
	languageTag: string;
	mixedLanguages: boolean;
	languages: Record<string, LanguageInfo>;
	items: AlarmDrillItem[];
	reviewCount: number;
	blitzCount: number;
}

interface AlarmAnswerInput {
	source: "review" | "blitz";
	cardId?: string;
	expected?: string;
	alternatives?: readonly string[];
	given: string;
	spans?: unknown;
	ms?: number;
	activeMs?: number;
	tz?: number;
	languageId?: string;
	hints?: number;
	target?: { slug: string; lemma: string; gloss: string; sentence: string; at: number };
	now?: Date;
}

interface AlarmAnswerOutcome {
	verdict: AnswerVerdict;
	expected: string;
	accepted: boolean;
	recordedToReview: boolean;
	rating?: number;
	reason?: MissReason;
}

function withoutPendingNote(reason: MissReason | null): MissReason | undefined {
	if (!reason) return undefined;
	if (!reason.other?.notePending) return reason;
	const { notePending: _unwritten, ...other } = reason.other;
	return { ...reason, other };
}

interface AlarmCompleteInput {
	languageId?: string;
	blitzReps: readonly {
		itemId: string;
		slug: string;
		languageId?: string;
		unit?: string;
		verdict: AnswerVerdict;
		given?: string;
		answer?: string;
		sentence?: string;
		translation?: string;
		lemma?: string;
		gloss?: string;
		latencyMs?: number;
		assisted?: boolean;
	}[];
	ms?: number;
	activeMs?: number;
	tz?: number;
	clientId?: string;
	now?: Date;
}

function resolveAlarmProfile(languageId?: string): LanguageProfile {
	const profile = languageId ?? activeProfile();
	if (!shownProfiles().includes(profile)) throw new Error("Alarm language is unavailable.");
	return profile;
}

function collectItemsForProfile(
	profile: LanguageProfile,
	poolSize: number,
	now: Date,
	tz?: number,
): { language: LanguageInfo; reviewItems: AlarmDrillItem[]; blitzItems: AlarmDrillItem[] } {
	return withProfile(profile, () => {
		const language = activeLanguage();
		const reviewItems: AlarmDrillItem[] = [];
		const blitzItems: AlarmDrillItem[] = [];
		const seenSentences = new Set<string>();

		reviewStatus(now, tz, { mint: true });
		const lexicon = loadLexicon();
		const hardWordSlugs = new Set(activeHardWords({ tz }).map((entry) => entry.slug));
		const cardMap = reviewStore.readCards();
		const allCards = Object.values(cardMap);
		const due = dueCards(allCards, now);
		const pendingNew = allCards.filter((card) => !card.suspended && card.state === "new");
		const reviewCandidates = [...due, ...pendingNew]
			.map((card, dueIndex) => {
				const entry = lexicon?.bySlug.get(card.slug);
				const exampleIndex = Number(card.id.split("#")[1]);
				const exampleSource = Number.isInteger(exampleIndex) ? entry?.examples[exampleIndex]?.src : undefined;
				const meta: AlarmCandidateMeta = {
					rank: entry?.rank,
					curated: exampleSource === "curated" || entry?.origin === "curated",
					wordCount: sentenceWordCount(card.sentence),
					lapses: card.lapses,
					hardWord: hardWordSlugs.has(card.slug),
					dueIndex,
				};
				return { card, meta };
			})
			.sort((left, right) => compareAlarmCandidates(left.meta, right.meta));

		for (const { card } of reviewCandidates) {
			if (reviewItems.length >= poolSize) break;
			if (!card.sentence || !card.answer || seenSentences.has(card.sentence)) continue;
			const blank = blankOf(card, undefined, cardMap);
			seenSentences.add(card.sentence);
			reviewItems.push({
				id: `review:${profile}:${card.id}`,
				source: "review",
				languageId: profile,
				cardId: card.id,
				slug: card.slug,
				lemma: card.lemma,
				gloss: card.gloss,
				sentence: card.sentence,
				translation: card.translation,
				pieces: blank.pieces,
				gaps: blank.gaps,
				answer: blank.answer,
				spans: blank.spans,
			});
		}

		const rawBlitzCandidates: Array<{
			item: ReturnType<typeof blitzFor>["items"][number];
			attempt: number;
			meta: AlarmCandidateMeta;
		}> = [];
		let blitzOrder = 0;
		for (let attempt = 0; attempt < 2 && reviewItems.length + rawBlitzCandidates.length < poolSize * 2; attempt++) {
			const plan = blitzFor(now.getTime() + attempt * 997);
			for (const blitzItem of plan.items) {
				if (!blitzItem.sentence || !blitzItem.answer || seenSentences.has(blitzItem.sentence)) continue;
				if (typeof blitzItem.before !== "string" || typeof blitzItem.after !== "string") continue;
				const entry = lexicon?.bySlug.get(blitzItem.slug);
				rawBlitzCandidates.push({
					item: blitzItem,
					attempt,
					meta: {
						rank: blitzItem.rank ?? entry?.rank,
						curated: entry?.origin === "curated",
						wordCount: sentenceWordCount(blitzItem.sentence),
						lapses: 0,
						hardWord: hardWordSlugs.has(blitzItem.slug),
						dueIndex: blitzOrder++,
					},
				});
			}
		}
		rawBlitzCandidates.sort((left, right) => compareAlarmCandidates(left.meta, right.meta));

		for (const { item: blitzItem, attempt } of rawBlitzCandidates) {
			if (reviewItems.length + blitzItems.length >= poolSize) break;
			if (seenSentences.has(blitzItem.sentence)) continue;
			seenSentences.add(blitzItem.sentence);
			blitzItems.push({
				id: `blitz:${profile}:${blitzItem.id}:${attempt}`,
				source: "blitz",
				languageId: profile,
				unit: blitzItem.unit,
				slug: blitzItem.slug,
				lemma: blitzItem.lemma,
				gloss: blitzItem.gloss,
				sentence: blitzItem.sentence,
				translation: blitzItem.translation,
				pieces: [blitzItem.before, blitzItem.after],
				gaps: [blitzItem.answer],
				answer: blitzItem.answer,
				...(blitzItem.alternatives?.length ? { alternatives: blitzItem.alternatives } : {}),
				...(blitzItem.form ? { form: blitzItem.form } : {}),
			});
		}

		return { language, reviewItems, blitzItems };
	});
}

function interleaveBuckets<T>(buckets: readonly (readonly T[])[], limit: number): T[] {
	const result: T[] = [];
	let round = 0;
	while (result.length < limit) {
		let added = false;
		for (const bucket of buckets) {
			const item = bucket[round];
			if (item !== undefined) {
				result.push(item);
				added = true;
				if (result.length >= limit) break;
			}
		}
		if (!added) break;
		round++;
	}
	return result;
}

export function alarmDrillFor(options: {
	count: number;
	tz?: number;
	now?: Date;
	hidden?: readonly string[];
}): AlarmDrillPayload {
	const now = options.now ?? new Date();
	const poolSize = Math.min(30, Math.max(options.count * 3, 15));
	const active = activeProfile();
	const ordered = shownProfiles()
		.filter(
			(profile) =>
				!options.hidden?.includes(profile) &&
				withProfile(profile, () => Boolean(progressStore.readSnapshot().record.goal?.onboardedAt)),
		)
		.sort((a, b) => Number(b === active) - Number(a === active));
	const perProfileCap = Math.max(8, Math.ceil(poolSize / Math.max(1, ordered.length)) + 2);

	const languages: Record<string, LanguageInfo> = {};
	const reviewBuckets: AlarmDrillItem[][] = [];
	const blitzBuckets: AlarmDrillItem[][] = [];

	for (const profile of ordered) {
		const collected = collectItemsForProfile(profile, perProfileCap, now, options.tz);
		if (collected.reviewItems.length === 0 && collected.blitzItems.length === 0) continue;
		languages[profile] = collected.language;
		if (collected.reviewItems.length > 0) reviewBuckets.push(collected.reviewItems);
		if (collected.blitzItems.length > 0) blitzBuckets.push(collected.blitzItems);
	}

	const reviewSelected = interleaveBuckets(reviewBuckets, poolSize);
	const blitzSelected = interleaveBuckets(blitzBuckets, Math.max(0, poolSize - reviewSelected.length));
	const items = [...reviewSelected, ...blitzSelected];

	const representedLanguages = [...new Set(items.map((item) => item.languageId))];
	const primaryProfile = representedLanguages[0] ?? "";
	const primaryLanguage = languages[primaryProfile];
	const mixedLanguages = representedLanguages.length > 1;

	return {
		languageId: mixedLanguages ? "all" : primaryProfile,
		languageName: mixedLanguages ? "your languages" : (primaryLanguage?.english ?? ""),
		languageEndonym: mixedLanguages ? "All languages" : (primaryLanguage?.endonym ?? ""),
		languageCode: primaryLanguage?.code ?? "",
		languageTag: primaryLanguage?.tag ?? "",
		mixedLanguages,
		languages,
		items,
		reviewCount: reviewSelected.length,
		blitzCount: blitzSelected.length,
	};
}

export function answerAlarmDrillItem(input: AlarmAnswerInput): AlarmAnswerOutcome {
	const profile = resolveAlarmProfile(input.languageId);
	const now = input.now ?? new Date();

	return withProfile(profile, () => {
		if (input.source === "review" && input.cardId) {
			const spans = spansOf(input.spans);
			const outcome = answerReview(
				{
					cardId: input.cardId,
					given: input.given,
					ms: input.ms,
					spans,
					...(input.hints ? { hints: input.hints } : {}),
				},
				now,
			);
			recordReviewXp(outcome.verdict, input.tz, now, input.ms, input.activeMs);
			const expected = blankOf(outcome.card, spans).answer;
			const reason =
				outcome.verdict === "wrong" ? withoutPendingNote(reviewMiss(input.cardId, input.given, spans)) : undefined;
			return {
				verdict: outcome.verdict,
				expected,
				accepted: outcome.verdict !== "wrong",
				recordedToReview: true,
				rating: outcome.rating,
				...(reason ? { reason } : {}),
			};
		}

		const expected = (input.expected ?? "").trim();
		const language = activeLanguage();
		const verdict = compareAnswer(expected, input.given, language.tag, input.alternatives ?? []);
		const reason =
			verdict === "wrong" && input.target
				? withoutPendingNote(sentenceMiss({ ...input.target, answer: expected }, input.given))
				: undefined;
		return {
			verdict,
			expected,
			accepted: verdict !== "wrong",
			recordedToReview: false,
			...(reason ? { reason } : {}),
		};
	});
}

export function completeAlarmDrill(input: AlarmCompleteInput): { recordedBlitzReps: number } {
	if (input.blitzReps.length === 0) return { recordedBlitzReps: 0 };
	const now = input.now ?? new Date();
	const grouped = new Map<LanguageProfile, (typeof input.blitzReps)[number][]>();

	for (const rep of input.blitzReps) {
		const profile = resolveAlarmProfile(rep.languageId ?? input.languageId);
		const bucket = grouped.get(profile) ?? [];
		bucket.push(rep);
		grouped.set(profile, bucket);
	}

	let recordedBlitzReps = 0;
	for (const [profile, groupReps] of grouped.entries()) {
		const ratio = groupReps.length / input.blitzReps.length;
		withProfile(profile, () => {
			const firstValidUnit = groupReps.find((rep) => isUnitId(rep.unit))?.unit;
			const unit: UnitId = isUnitId(firstValidUnit) ? firstValidUnit : "words";
			const reps: RepResult[] = groupReps.map((rep) => ({
				itemId: rep.itemId,
				slug: rep.slug,
				kind: "type",
				verdict: rep.verdict,
				...(rep.assisted ? { assisted: true } : {}),
				first: { given: rep.given ?? "", verdict: rep.verdict },
				...(rep.latencyMs !== undefined ? { latencyMs: rep.latencyMs } : {}),
				detail: {
					unit: rep.unit,
					lemma: rep.lemma,
					gloss: rep.gloss,
					sentence: rep.sentence,
					translation: rep.translation,
					answer: rep.answer,
					given: rep.given,
					latencyMs: rep.latencyMs,
				},
			}));

			recordLesson(
				{
					unit,
					mode: "blitz",
					reps,
					ms: input.ms !== undefined ? Math.max(1000, Math.round(input.ms * ratio)) : undefined,
					activeMs: input.activeMs !== undefined ? Math.max(1000, Math.round(input.activeMs * ratio)) : undefined,
					tz: input.tz,
					clientId: input.clientId ? `${input.clientId}:${profile}` : undefined,
				},
				now,
			);
			recordedBlitzReps += reps.length;
		});
	}

	return { recordedBlitzReps };
}
