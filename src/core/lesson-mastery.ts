import type { LessonFocus, UnitId, UnitStage } from "./lesson.ts";

export interface MasteryRepInput {
	item: {
		id: string;
		sentence: string;
		before: string;
		answer: string;
		after: string;
		translation: string;
		trigger?: string;
		again?: boolean;
	};
	verdict: "exact" | "accents" | "wrong";
	assisted?: boolean;
}

export interface RepairedForm {
	id: string;
	sentence: string;
	before: string;
	answer: string;
	after: string;
	translation: string;
	repairedOn: "second-try" | "comeback";
}

export interface LessonMasteryProof {
	total: number;
	firstTryRight: number;
	endRight: number;
	repaired: RepairedForm[];
}

export type FlowNudge =
	| {
			kind: "steep";
			accuracyPct: number;
			unit: UnitId;
			triggers: string[];
	  }
	| {
			kind: "easy";
			accuracyPct: number;
			unit: UnitId;
			stage?: UnitStage;
			canStepUp: boolean;
	  };

function isCleanRight(rep: MasteryRepInput): boolean {
	return rep.verdict === "exact" && !rep.assisted;
}

export function computeLessonMastery(reps: readonly MasteryRepInput[]): LessonMasteryProof {
	const firstGo = reps.filter((rep) => !rep.item.again);
	const comebacks = reps.filter((rep) => Boolean(rep.item.again));
	const total = firstGo.length;
	let firstTryRight = 0;
	let endRight = 0;
	const repaired: RepairedForm[] = [];
	const seenSentences = new Set<string>();

	for (const rep of firstGo) {
		if (isCleanRight(rep)) {
			firstTryRight++;
			endRight++;
			continue;
		}
		const comebackRight = comebacks.find((back) => back.item.sentence === rep.item.sentence && isCleanRight(back));
		const secondTryRight = Boolean(rep.assisted && rep.verdict !== "wrong");
		if (!comebackRight && !secondTryRight) continue;
		endRight++;
		if (seenSentences.has(rep.item.sentence)) continue;
		seenSentences.add(rep.item.sentence);
		repaired.push({
			id: rep.item.id,
			sentence: rep.item.sentence,
			before: rep.item.before,
			answer: rep.item.answer,
			after: rep.item.after,
			translation: rep.item.translation,
			repairedOn: comebackRight ? "comeback" : "second-try",
		});
	}

	return { total, firstTryRight, endRight, repaired };
}

export function computeFlowNudge(input: {
	mode: "lesson" | "blitz";
	focus?: LessonFocus;
	unit: UnitId;
	stage?: UnitStage;
	firstTryRight: number;
	total: number;
	missedReps: readonly MasteryRepInput[];
}): FlowNudge | null {
	if (input.mode !== "lesson" || input.focus || input.total < 6) return null;
	const accuracy = input.firstTryRight / input.total;
	const accuracyPct = Math.round(accuracy * 100);
	if (accuracy < 0.5) {
		const triggers: string[] = [];
		const seen = new Set<string>();
		for (const rep of input.missedReps) {
			const trigger = rep.item.trigger?.trim();
			if (!trigger || seen.has(trigger)) continue;
			seen.add(trigger);
			triggers.push(trigger);
			if (triggers.length >= 4) break;
		}
		return {
			kind: "steep",
			accuracyPct,
			unit: input.unit,
			triggers,
		};
	}
	if (accuracy > 0.9) {
		return {
			kind: "easy",
			accuracyPct,
			unit: input.unit,
			stage: input.stage,
			canStepUp: input.stage !== "strong",
		};
	}
	return null;
}
