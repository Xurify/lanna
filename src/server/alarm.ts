import { activeProfile, shownProfiles, withProfile, type LanguageProfile } from "../../config.ts";
import { compareAnswer, dueCards, isUnitId, type AnswerVerdict, type Span, type UnitId } from "../core/index.ts";
import { reviewStore } from "../store/review.ts";
import { activeLanguage } from "./active-language.ts";
import { blitzFor, recordLesson, recordReviewXp, type RepResult } from "./lesson.ts";
import { answerReview, blankOf, reviewStatus, spansOf } from "./review.ts";

export interface AlarmDrillItem {
	id: string;
	source: "review" | "blitz";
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
	if (languageId && shownProfiles().includes(languageId)) {
		return languageId as LanguageProfile;
	}
	return activeProfile();
}

export function alarmDrillFor(options: {
	count: number;
	tz?: number;
	languageId?: string;
	now?: Date;
}): AlarmDrillPayload {
	const profile = resolveAlarmProfile(options.languageId);
	const now = options.now ?? new Date();
	const poolSize = Math.min(30, Math.max(options.count * 3, 15));

	return withProfile(profile, () => {
		const language = activeLanguage();
		const items: AlarmDrillItem[] = [];
		const seenSentences = new Set<string>();
		let reviewCount = 0;
		let blitzCount = 0;

		reviewStatus(now, options.tz, { mint: true });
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
				id: `review:${card.id}`,
				source: "review",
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
					id: `blitz:${blitzItem.id}:${attempt}`,
					source: "blitz",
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

		return {
			languageId: profile,
			languageName: language.english,
			languageEndonym: language.endonym,
			languageCode: language.code,
			languageTag: language.tag,
			items,
			reviewCount,
			blitzCount,
		};
	});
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
	const profile = resolveAlarmProfile(input.languageId);
	const now = input.now ?? new Date();

	return withProfile(profile, () => {
		const firstValidUnit = input.blitzReps.find((rep) => isUnitId(rep.unit))?.unit;
		const unit: UnitId = isUnitId(firstValidUnit) ? firstValidUnit : "words";
		const reps: RepResult[] = input.blitzReps.map((rep) => ({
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
				ms: input.ms,
				activeMs: input.activeMs,
				tz: input.tz,
				clientId: input.clientId,
			},
			now,
		);

		return { recordedBlitzReps: reps.length };
	});
}
