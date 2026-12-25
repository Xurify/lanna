import { LISTEN_FLOOR, LISTEN_MINUTES } from "./listen.ts";
import type { VideoRecord } from "./watch.ts";

export type TargetLadderKind = "watch" | "speak";

export type TargetLadderActionKind =
	| "watch-sample"
	| "inline-recall"
	| "watch-prep"
	| "watch-sections"
	| "watch-step"
	| "watch-flow"
	| "speak-self-talk"
	| "speak-script"
	| "speak-speed"
	| "speak-tutor";

export interface TargetLadderWarmupWord {
	text: string;
	lemma: string;
	gloss: string;
	example?: string;
	slug?: string;
}

export interface TargetLadderCompletion {
	at: string;
	skipped?: boolean;
	sampleKey?: string;
	day: string;
	note?: string;
	missedWords?: string[];
	comprehension?: { right: number; total: number };
}

export interface TargetLadderRecord {
	id: string;
	kind: TargetLadderKind;
	targetId: string;
	title: string;
	createdAt: string;
	baselineCoverage?: number;
	baselineUnknownCount?: number;
	completedDays: Record<number, TargetLadderCompletion>;
	dismissedAt?: string;
}

export interface TargetLadderRungView {
	day: number;
	title: string;
	subtitle: string;
	minutes: number;
	status: "done" | "skipped" | "active" | "upcoming";
	completedNote?: string;
	actionLabel: string;
	actionKind: TargetLadderActionKind;
	href?: string;
}

export interface TargetLadderView {
	id: string;
	kind: TargetLadderKind;
	targetId: string;
	title: string;
	subtitle: string;
	activeDay: number;
	allDone: boolean;
	baselineCoverage?: number;
	currentCoverage?: number;
	baselineUnknownCount?: number;
	remainingUnknownCount?: number;
	todayMinutes: number;
	goalMinutes: number;
	warmupWords: TargetLadderWarmupWord[];
	dayOneComprehension?: { right: number; total: number };
	dayFiveComprehension?: { right: number; total: number };
	rungs: TargetLadderRungView[];
}

export function listeningSample(video: Pick<VideoRecord, "segments">) {
	const segments = video.segments.slice(0, 3);
	return { segments, key: JSON.stringify(segments.map((s) => [s.start, s.end, s.sk])) };
}
export function sampleScore(video: Pick<VideoRecord, "segments">, sample: unknown) {
	const { segments, key } = listeningSample(video);
	if (!sample || typeof sample !== "object" || !("key" in sample) || sample.key !== key || !("answers" in sample))
		return null;
	const answers = sample.answers;
	if (
		!segments.length ||
		!Array.isArray(answers) ||
		answers.length !== segments.length ||
		!answers.every((a) => typeof a === "boolean")
	)
		return null;
	return { sampleKey: key, comprehension: { right: answers.filter(Boolean).length, total: answers.length } };
}
export const LADDER_COVERAGE_FLOOR = LISTEN_FLOOR;
const SPEAK_SCENE_MINUTES = 6;

function clampRung(value: number, floor: number, ceiling: number): number {
	const safeCeiling = Math.max(3, ceiling);
	if (safeCeiling <= floor) return safeCeiling;
	return Math.max(floor, Math.min(safeCeiling, value));
}

export function targetLadderMinutes(input: {
	kind: TargetLadderKind;
	targetMinutes: number;
	goalMinutes: number;
}): [number, number, number, number, number] {
	const budgetCap = Math.max(3, Math.min(600, Math.round(input.goalMinutes)));
	if (input.kind === "speak") {
		const cap = Math.min(budgetCap, SPEAK_SCENE_MINUTES);
		return [
			clampRung(4, 3, cap),
			clampRung(5, 3, cap),
			clampRung(5, 3, cap),
			clampRung(6, 3, cap),
			clampRung(6, 3, cap),
		];
	}
	const videoMinutes = Math.max(3, Math.ceil(input.targetMinutes));
	return [
		clampRung(5, 3, budgetCap),
		clampRung(Math.round(videoMinutes * 0.6), 5, budgetCap),
		clampRung(Math.round(videoMinutes * 0.85), 6, budgetCap),
		clampRung(Math.round(videoMinutes * 1.2), 8, budgetCap),
		clampRung(videoMinutes, 3, budgetCap),
	];
}

const SCENE_PATTERNS: Array<{ scene: string; pattern: RegExp }> = [
	{ scene: "doctor", pattern: /\b(doctor|clinic|hospital|gp|sick|pain|hurt|lek[aá]r|nemoc|bol[ií])\b/i },
	{ scene: "station", pattern: /\b(station|train|ticket|platform|bus|flight|airport|stanic|vlak|l[ií]stok)\b/i },
	{ scene: "hotel", pattern: /\b(hotel|hostel|guest ?house|room|check ?in|reservation|penzi[oó]n|izb)\b/i },
	{ scene: "family", pattern: /\b(family|in-law|mother|father|sister|brother|parents|rodin|mama|otec)\b/i },
	{ scene: "restaurant", pattern: /\b(restaurant|dinner|lunch|menu|waiter|bill|re[sš]taur|ve[cč]er|obed)\b/i },
	{ scene: "cafe", pattern: /\b(caf[eé]|coffee|cake|tea|pastry|kaviare[nň]|k[aá]v)\b/i },
	{ scene: "shop", pattern: /\b(market|shop|store|grocer|buy|price|trh|obchod|k[uú]p)\b/i },
	{ scene: "colleague", pattern: /\b(colleague|office|work|meeting|boss|job|koleg|pr[aá]c)\b/i },
	{ scene: "film", pattern: /\b(film|movie|cinema|series|podcast|kin[oae]|seri[aá]l)\b/i },
	{ scene: "news", pattern: /\b(news|newspaper|spr[aá]v[ay]|noviny)\b/i },
	{ scene: "flat", pattern: /\b(apartment|flat|rent|landlord|byt|pren[aá]jom|n[aá]jom)\b/i },
	{ scene: "way", pattern: /\b(way|street|direction|lost|map|cest|ulic)\b/i },
];

export function matchSpeakSceneForDated(title: string, words?: string | null): string {
	const text = `${title} ${words ?? ""}`.trim();
	for (const entry of SCENE_PATTERNS) {
		if (entry.pattern.test(text)) return entry.scene;
	}
	return "cafe";
}

function resolveProgress(record: TargetLadderRecord | undefined): {
	activeDay: number;
	allDone: boolean;
} {
	for (let day = 1; day <= 5; day++) {
		if (!record?.completedDays[day]) return { activeDay: day, allDone: false };
	}
	return { activeDay: 5, allDone: true };
}

function statusOf(
	day: number,
	record: TargetLadderRecord | undefined,
	activeDay: number,
): "done" | "skipped" | "active" | "upcoming" {
	if (record?.completedDays[day]?.skipped) return "skipped";
	if (record?.completedDays[day]) return "done";
	return day === activeDay ? "active" : "upcoming";
}

export function buildWatchLadderView(input: {
	video: Pick<VideoRecord, "id" | "title" | "durationSec" | "coverage" | "unknownCount" | "preTeach">;
	record?: TargetLadderRecord;
	currentCoverage: number;
	remainingUnknownCount: number;
	goalMinutes: number;
	warmupWords?: TargetLadderWarmupWord[];
}): TargetLadderView {
	const { video, record } = input;
	const rungsMinutes = targetLadderMinutes({
		kind: "watch",
		targetMinutes: Math.max(3, Math.ceil(video.durationSec / 60)),
		goalMinutes: input.goalMinutes,
	});
	const { activeDay, allDone } = resolveProgress(record);
	const defaultDayOneWords: TargetLadderWarmupWord[] = video.preTeach.slice(0, 6).map((word) => ({
		text: word.lemma,
		lemma: word.lemma,
		gloss: word.gloss,
		example: word.example,
		...(word.slug ? { slug: word.slug } : {}),
	}));
	const previousMisses = activeDay > 1 ? (record?.completedDays[activeDay - 1]?.missedWords ?? []) : [];
	const missWords: TargetLadderWarmupWord[] = previousMisses
		.map((lemma) => defaultDayOneWords.find((word) => word.lemma === lemma))
		.filter((word): word is TargetLadderWarmupWord => !!word);
	const warmupWords = input.warmupWords ?? (activeDay === 1 ? defaultDayOneWords : missWords);

	const definitions: Array<{
		day: number;
		title: string;
		subtitle: string;
		actionLabel: string;
		actionKind: TargetLadderActionKind;
	}> = [
		{
			day: 1,
			title: "Listen before practice",
			subtitle: "Listen to up to three short clips. Mark each one you understand on the first listen.",
			actionLabel: "Listen to clips",
			actionKind: "watch-sample",
		},
		{
			day: 2,
			title: "2-min recap + Get ready summary",
			subtitle:
				previousMisses.length > 0
					? `Recheck ${previousMisses.length} Day 1 ${previousMisses.length === 1 ? "miss" : "misses"}, then build and drill the Get ready summary.`
					: "Read what the video is about, hear the level-matched summary, and fill its key words.",
			actionLabel: "Open Get ready",
			actionKind: "watch-prep",
		},
		{
			day: 3,
			title: "Practical reps — Study sections",
			subtitle:
				previousMisses.length > 0
					? `Recheck ${previousMisses.length} Day 2 ${previousMisses.length === 1 ? "miss" : "misses"}, then drill the focused Study sections.`
					: "Practice the hardest lines in Study sections by typing the key words into context.",
			actionLabel: "Open Study sections",
			actionKind: "watch-sections",
		},
		{
			day: 4,
			title: "Flow-zone run — Line by line at 1x",
			subtitle: "Watch line by line with captions hidden first, replaying only where meaning breaks.",
			actionLabel: "Line by line",
			actionKind: "watch-step",
		},
		{
			day: 5,
			title: "Watch straight through",
			subtitle: record?.completedDays[1]?.sampleKey
				? "Check the same clips again, then watch the whole video."
				: "Watch the whole video without stopping.",
			actionLabel: "Straight through",
			actionKind: "watch-flow",
		},
	];
	const rungs: TargetLadderRungView[] = definitions.map((definition, index) => ({
		day: definition.day,
		title: definition.title,
		subtitle: definition.subtitle,
		minutes: rungsMinutes[index]!,
		status: statusOf(definition.day, record, activeDay),
		...(record?.completedDays[definition.day]?.note
			? { completedNote: record.completedDays[definition.day]!.note }
			: {}),
		actionLabel: definition.actionLabel,
		actionKind: definition.actionKind,
	}));
	return {
		id: `watch:${video.id}`,
		kind: "watch",
		targetId: video.id,
		title: video.title,
		subtitle: "Five focused days from unfamiliar clip to straight-through listening.",
		activeDay,
		allDone,
		baselineCoverage: record?.baselineCoverage ?? video.coverage,
		currentCoverage: input.currentCoverage,
		baselineUnknownCount: record?.baselineUnknownCount ?? video.unknownCount,
		remainingUnknownCount: input.remainingUnknownCount,
		todayMinutes: rungsMinutes[activeDay - 1]!,
		goalMinutes: input.goalMinutes,
		warmupWords,
		...(record?.completedDays[1]?.sampleKey && record.completedDays[1].comprehension
			? { dayOneComprehension: record.completedDays[1]!.comprehension }
			: {}),
		...(record?.completedDays[5]?.sampleKey &&
		record.completedDays[1]?.sampleKey === record.completedDays[5].sampleKey &&
		record.completedDays[5]?.comprehension
			? { dayFiveComprehension: record.completedDays[5]!.comprehension }
			: {}),
		rungs,
	};
}

export function buildSpeakLadderView(input: {
	milestone: { id: string; title: string; words?: string | null; date?: string };
	record?: TargetLadderRecord;
	goalMinutes: number;
	scriptedScenes?: ReadonlySet<string>;
	warmupWords?: TargetLadderWarmupWord[];
}): TargetLadderView {
	const { milestone, record } = input;
	const rungsMinutes = targetLadderMinutes({
		kind: "speak",
		targetMinutes: SPEAK_SCENE_MINUTES,
		goalMinutes: input.goalMinutes,
	});
	const { activeDay, allDone } = resolveProgress(record);
	const matchedScene = matchSpeakSceneForDated(milestone.title, milestone.words);
	const hasScript = input.scriptedScenes?.has(matchedScene) ?? false;
	const warmupWords = input.warmupWords ?? [];
	const displayTitle = milestone.words?.trim() || milestone.title;
	const definitions: Array<{
		day: number;
		title: string;
		subtitle: string;
		actionLabel: string;
		actionKind: TargetLadderActionKind;
		href: string;
	}> = [
		{
			day: 1,
			title: "Baseline key phrases for the scene",
			subtitle:
				warmupWords.length > 0
					? "Check core phrases for this situation before trying a live conversation."
					: "Rehearse your opening lines aloud in Self-talk before stepping into the live scene.",
			actionLabel: warmupWords.length > 0 ? "Check key phrases" : "Open Self-talk",
			actionKind: warmupWords.length > 0 ? "inline-recall" : "speak-self-talk",
			href: "/speak/self-talk",
		},
		{
			day: 2,
			title: "2-min recap + Scripted walkthrough",
			subtitle: hasScript
				? "Recap Day 1 phrases, then step through the scripted conversation turn by turn."
				: "Recap Day 1 phrases, then walk through the scene slowly with the tutor.",
			actionLabel: "Walk through script",
			actionKind: "speak-script",
			href: hasScript ? `/speak/tutor?scene=${matchedScene}&mode=script` : `/speak/tutor?scene=${matchedScene}`,
		},
		{
			day: 3,
			title: "Shadow & speed reps",
			subtitle: `Say familiar lines cleanly across three shrinking windows (${LISTEN_MINUTES} min pace).`,
			actionLabel: "Open Speed",
			actionKind: "speak-speed",
			href: "/speed?mode=fast",
		},
		{
			day: 4,
			title: "Live Speak with self-repair prompts, no script",
			subtitle: "Run the scene without a script; repair slips when prompted instead of resetting.",
			actionLabel: "Practice live",
			actionKind: "speak-tutor",
			href: `/speak/tutor?scene=${matchedScene}`,
		},
		{
			day: 5,
			title: "Full live scene run & compare against Day 1",
			subtitle: "Complete the full conversation start to finish and review how smooth it feels.",
			actionLabel: "Run full scene",
			actionKind: "speak-tutor",
			href: `/speak/tutor?scene=${matchedScene}`,
		},
	];
	const rungs: TargetLadderRungView[] = definitions.map((definition, index) => ({
		day: definition.day,
		title: definition.title,
		subtitle: definition.subtitle,
		minutes: rungsMinutes[index]!,
		status: statusOf(definition.day, record, activeDay),
		...(record?.completedDays[definition.day]?.note
			? { completedNote: record.completedDays[definition.day]!.note }
			: {}),
		actionLabel: definition.actionLabel,
		actionKind: definition.actionKind,
		href: definition.href,
	}));
	return {
		id: `speak:${milestone.id}`,
		kind: "speak",
		targetId: milestone.id,
		title: displayTitle,
		subtitle: milestone.date
			? `Dated scene for ${milestone.date} — short daily rehearsals to reach conversational comfort.`
			: "Five short rehearsals to handle this scene cleanly.",
		activeDay,
		allDone,
		todayMinutes: rungsMinutes[activeDay - 1]!,
		goalMinutes: input.goalMinutes,
		warmupWords,
		rungs,
	};
}
