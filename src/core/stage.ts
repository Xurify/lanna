import type { MilestoneEstimate } from "./milestones.ts";

export interface StageMeter {
	have: number;
	need: number;
	estimated: boolean;
}

export interface StageView {
	title: string | null;
	line: string;
	detail: string | null;
	binding: "words" | "speed" | null;
	words: StageMeter | null;
	speed: StageMeter | null;
}

export function nearestOpen(milestones: readonly MilestoneEstimate[]): MilestoneEstimate | null {
	const open = milestones.filter((m) => m.status !== "reached");
	if (open.length === 0) return null;
	const days = (m: MilestoneEstimate) => m.eta.daysPace ?? m.eta.daysPlanned ?? Number.POSITIVE_INFINITY;
	return open.reduce((best, m) => (days(m) < days(best) ? m : best));
}

const none: Pick<StageView, "binding" | "words" | "speed"> = { binding: null, words: null, speed: null };

export function stageSentence(milestones: readonly MilestoneEstimate[]): StageView {
	if (milestones.length === 0) return { title: null, line: "Nothing to measure yet.", detail: null, ...none };
	const target = nearestOpen(milestones);
	if (!target)
		return { title: null, line: "Every milestone the app tracks is reached by this estimate.", detail: null, ...none };
	const title = `"${target.def.title}"`;
	const estimated = target.speed.basis === "level";
	const meters = {
		words: { have: target.words.have, need: target.words.need, estimated: true },
		speed: target.speed.need > 0 ? { have: target.speed.have, need: target.speed.need, estimated } : null,
	};
	if (target.binding === "speed") {
		return {
			title: target.def.title,
			line: `Speed limits ${title}: about ${target.speed.have} words a minute are understood, and this needs about ${target.speed.need}.`,
			detail: estimated
				? "The speed is the level's estimate until a few Listen or Watch sessions measure it."
				: "Speed grows with hours of Listen and Watch, not with learning words alone.",
			binding: "speed",
			...meters,
		};
	}
	if (target.binding === "words") {
		return {
			title: target.def.title,
			line: `Words limit ${title}: estimated vocabulary ${target.words.have} of about ${target.words.need} words needed.`,
			detail: target.words.toGo > 0 ? `${target.words.toGo} more to go.` : null,
			binding: "words",
			...meters,
		};
	}
	return {
		title: target.def.title,
		line: `Words and speed both have a way to go for ${title}.`,
		detail: null,
		binding: null,
		...meters,
	};
}
