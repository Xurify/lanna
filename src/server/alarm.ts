import { activeProfile, shownProfiles, withProfile, type LanguageProfile } from "../../config.ts";
import {
	ALL_ALARM_LANGUAGES,
	compareAnswer,
	dueCards,
	isUnitId,
	type AnswerVerdict,
	type LanguageInfo,
	type Span,
	type UnitId,
} from "../core/index.ts";
import { reviewStore } from "../store/review.ts";
import { activeLanguage } from "./active-language.ts";
import { blitzFor, recordLesson, recordReviewXp, type RepResult } from "./lesson.ts";
import { answerReview, blankOf, reviewStatus, spansOf } from "./review.ts";

export interface AlarmDrillItem {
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

export interface AlarmDrillPayload {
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

export interface AlarmAnswerInput {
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
	now?: Date;
}

export interface AlarmAnswerOutcome {
	verdict: AnswerVerdict;
	expected: string;
	accepted: boolean;
	recordedToReview: boolean;
}

export interface AlarmCompleteInput {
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
	}[];
	ms?: number;
	activeMs?: number;
	tz?: number;
	clientId?: string;
	now?: Date;
}

function resolveAlarmProfile(languageId?: string): LanguageProfile {
	if (languageId && languageId !== ALL_ALARM_LANGUAGES && shownProfiles().includes(languageId)) {
		return languageId as LanguageProfile;
	}
	return activeProfile();
}

function collectItemsForProfile(
	profile: LanguageProfile,
	poolSize: number,
	now: Date,
	tz?: number,
): { language: LanguageInfo; items: AlarmDrillItem[]; reviewCount: number; blitzCount: number } {
	return withProfile(profile, () => {
		const language = activeLanguage();
		const items: AlarmDrillItem[] = [];
		const seenSentences = new Set<string>();
		let reviewCount = 0;
		let blitzCount = 0;

		reviewStatus(now, tz, { mint: true });
		const cardMap = reviewStore.readCards();
		const allCards = Object.values(cardMap);
		const due = dueCards(allCards, now);
		const pendingNew = allCards.filter((card) => !card.suspended && card.state === "new");
		const reviewCandidates = [...due, ...pendingNew];

		for (const card of reviewCandidates) {
			if (items.length >= poolSize) break;
			if (!card.sentence || !card.answer || seenSentences.has(card.sentence)) continue;
			const blank = blankOf(card, undefined, cardMap);
			seenSentences.add(card.sentence);
			items.push({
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
			reviewCount++;
		}

		for (let attempt = 0; attempt < 2 && items.length < poolSize; attempt++) {
			const plan = blitzFor(now.getTime() + attempt * 997);
			for (const blitzItem of plan.items) {
				if (items.length >= poolSize) break;
				if (!blitzItem.sentence || !blitzItem.answer || seenSentences.has(blitzItem.sentence)) continue;
				if (typeof blitzItem.before !== "string" || typeof blitzItem.after !== "string") continue;
				seenSentences.add(blitzItem.sentence);
				items.push({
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
				blitzCount++;
			}
		}

		return { language, items, reviewCount, blitzCount };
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
	languageId?: string;
	now?: Date;
}): AlarmDrillPayload {
	const now = options.now ?? new Date();
	const poolSize = Math.min(30, Math.max(options.count * 3, 15));

	if (options.languageId === ALL_ALARM_LANGUAGES) {
		const profiles = shownProfiles();
		const active = activeProfile();
		const ordered = [active, ...profiles.filter((profile) => profile !== active)];
		const perProfileCap = Math.max(6, Math.ceil(poolSize / Math.max(1, ordered.length)) + 2);
		const languages: Record<string, LanguageInfo> = {};
		const buckets: AlarmDrillItem[][] = [];

		for (const profile of ordered) {
			const collected = collectItemsForProfile(profile as LanguageProfile, perProfileCap, now, options.tz);
			if (collected.items.length === 0) continue;
			languages[profile] = collected.language;
			buckets.push(collected.items);
		}

		const items = interleaveBuckets(buckets, poolSize);
		const firstLanguage = languages[ordered[0]!] ?? Object.values(languages)[0] ?? withProfile(active, activeLanguage);
		const uniqueLanguageCount = Object.keys(languages).length;
		const reviewCount = items.filter((item) => item.source === "review").length;
		const blitzCount = items.length - reviewCount;

		return {
			languageId: uniqueLanguageCount > 1 ? ALL_ALARM_LANGUAGES : (firstLanguage.id ?? active),
			languageName: uniqueLanguageCount > 1 ? "all languages" : firstLanguage.english,
			languageEndonym: uniqueLanguageCount > 1 ? "All languages" : firstLanguage.endonym,
			languageCode: firstLanguage.code,
			languageTag: firstLanguage.tag,
			mixedLanguages: uniqueLanguageCount > 1,
			languages,
			items,
			reviewCount,
			blitzCount,
		};
	}

	const profile = resolveAlarmProfile(options.languageId);
	const collected = collectItemsForProfile(profile, poolSize, now, options.tz);
	return {
		languageId: profile,
		languageName: collected.language.english,
		languageEndonym: collected.language.endonym,
		languageCode: collected.language.code,
		languageTag: collected.language.tag,
		mixedLanguages: false,
		languages: { [profile]: collected.language },
		items: collected.items,
		reviewCount: collected.reviewCount,
		blitzCount: collected.blitzCount,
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
				},
				now,
			);
			recordReviewXp(outcome.verdict, input.tz, now, input.ms, input.activeMs);
			const expected = blankOf(outcome.card, spans).answer;
			return {
				verdict: outcome.verdict,
				expected,
				accepted: outcome.verdict !== "wrong",
				recordedToReview: true,
			};
		}

		const expected = (input.expected ?? "").trim();
		const language = activeLanguage();
		const verdict = compareAnswer(expected, input.given, language.tag, input.alternatives ?? []);
		return {
			verdict,
			expected,
			accepted: verdict !== "wrong",
			recordedToReview: false,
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
