import type { UnitId } from "./lesson.ts";
import type { WritingSlip, WritingSlipKind } from "./writing-check.ts";

export const WEAK_WRITING_SLIPS = 2;
export const WEAK_WRITING_DAYS = 21;
const TOPICS_SHOWN = 6;
const DAY_MS = 86_400_000;

export interface WrittenSlip {
	kind: WritingSlipKind;
	rule: string;
	focus: string;
	found: string;
	fix?: string;
	expected?: string;
	help: number;
	unit?: UnitId;
	slug?: string;
}

export interface WrittenText {
	id: string;
	at: string;
	day: string;
	prompt: string;
	text: string;
	final: string;
	words: number;
	slips: WrittenSlip[];
	xp: number;
	ms: number;
}

export interface WritingCheck {
	text: string;
	slips: WritingSlip[];
	words: number;
	xp: number;
	hasDictionary: boolean;
}

export interface WritingOutcome {
	text: WrittenText;
	alone: number;
	helped: number;
	left: number;
	queued: string[];
	known: number;
	summaryXp: number;
	duplicate: boolean;
}

export interface WritingTopic {
	focus: string;
	unit?: UnitId;
	slips: number;
	texts: number;
	lastFound: string;
	lastFix: string | null;
	lastAt: string;
}

export interface WritingAnalysis {
	texts: number;
	words: number;
	slips: number;
	alone: number;
	helped: number;
	left: number;
	topics: WritingTopic[];
}

export function writingSlipsOnUnit(texts: readonly WrittenText[], unit: string, now: Date): number {
	const cut = now.getTime() - WEAK_WRITING_DAYS * DAY_MS;
	return texts
		.filter((text) => Date.parse(text.at) >= cut)
		.reduce((sum, text) => sum + text.slips.filter((slip) => slip.unit === unit).length, 0);
}

export function analyzeWriting(texts: readonly WrittenText[]): WritingAnalysis {
	const topics = new Map<string, WritingTopic & { ids: Set<string> }>();
	const slips = texts.flatMap((text) => text.slips.map((slip) => ({ text, slip })));
	for (const { text, slip } of slips) {
		const topic = topics.get(slip.focus) ?? {
			focus: slip.focus,
			slips: 0,
			texts: 0,
			lastFound: "",
			lastFix: null,
			lastAt: "",
			ids: new Set<string>(),
		};
		topic.slips++;
		topic.ids.add(text.id);
		if (text.at >= topic.lastAt) {
			topic.lastAt = text.at;
			topic.lastFound = slip.found;
			topic.lastFix = slip.fix ?? slip.expected ?? null;
			if (slip.unit) topic.unit = slip.unit;
		}
		topics.set(slip.focus, topic);
	}
	const fixed = slips.filter(({ slip }) => slip.fix !== undefined);
	return {
		texts: texts.length,
		words: texts.reduce((sum, text) => sum + text.words, 0),
		slips: slips.length,
		alone: fixed.filter(({ slip }) => slip.help === 0).length,
		helped: fixed.filter(({ slip }) => slip.help > 0).length,
		left: slips.length - fixed.length,
		topics: [...topics.values()]
			.sort((a, b) => b.slips - a.slips || b.lastAt.localeCompare(a.lastAt))
			.slice(0, TOPICS_SHOWN)
			.map(({ ids, ...topic }) => ({ ...topic, texts: ids.size })),
	};
}
