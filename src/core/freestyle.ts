import { foldDiacritics } from "./language.ts";
import { rng, shuffle } from "./lesson.ts";
import type { FlowSummary } from "./speech-flow.ts";

export type FreestyleStageId = "build" | "steady" | "flow" | "improv";

export interface FreestyleStageConfig {
	id: FreestyleStageId;
	order: number;
	label: string;
	shortLine: string;
	bpm: number | null;
	bars: number;
	lookahead: number;
	openersMode: "always" | "on-stall" | "never";
	rhymePairsDefault: boolean;
}

export const FREESTYLE_STAGES: readonly FreestyleStageConfig[] = [
	{
		id: "build",
		order: 1,
		label: "Build",
		shortLine: "Untimed · Space advances each bar",
		bpm: null,
		bars: 4,
		lookahead: 3,
		openersMode: "always",
		rhymePairsDefault: false,
	},
	{
		id: "steady",
		order: 2,
		label: "Steady",
		shortLine: "60 BPM · 4 s per bar",
		bpm: 60,
		bars: 6,
		lookahead: 3,
		openersMode: "always",
		rhymePairsDefault: true,
	},
	{
		id: "flow",
		order: 3,
		label: "Flow",
		shortLine: "72 BPM · openers on stall",
		bpm: 72,
		bars: 8,
		lookahead: 2,
		openersMode: "on-stall",
		rhymePairsDefault: true,
	},
	{
		id: "improv",
		order: 4,
		label: "Improv",
		shortLine: "80 BPM · 1-bar lookahead",
		bpm: 80,
		bars: 8,
		lookahead: 1,
		openersMode: "never",
		rhymePairsDefault: true,
	},
];

export interface BridgeOpener {
	text: string;
	en: string;
}

const BRIDGE_OPENERS_BY_CODE: Readonly<Record<string, readonly BridgeOpener[]>> = {
	sk: [
		{ text: "Každé ráno…", en: "Every morning…" },
		{ text: "Najprv si dám…", en: "First I have…" },
		{ text: "Potom idem…", en: "Then I go…" },
		{ text: "Dnes potrebujem…", en: "Today I need…" },
		{ text: "Vždy keď mám…", en: "Whenever I have…" },
		{ text: "Zdá sa mi, že…", en: "It seems to me that…" },
	],
	ru: [
		{ text: "Каждое утро…", en: "Every morning…" },
		{ text: "Сначала я…", en: "First I…" },
		{ text: "Потом я иду…", en: "Then I go…" },
		{ text: "Сегодня мне нужно…", en: "Today I need…" },
		{ text: "Каждый раз, когда…", en: "Every time when…" },
		{ text: "Мне кажется, что…", en: "It seems to me that…" },
	],
	et: [
		{ text: "Igal hommikul…", en: "Every morning…" },
		{ text: "Kõigepealt ma…", en: "First I…" },
		{ text: "Siis ma lähen…", en: "Then I go…" },
		{ text: "Täna mul on vaja…", en: "Today I need…" },
		{ text: "Alati, kui ma…", en: "Whenever I…" },
		{ text: "Mulle tundub, et…", en: "It seems to me that…" },
	],
};

export interface FreestyleCandidate {
	slug: string;
	lemma: string;
	gloss: string;
	forms: readonly string[];
	rank: number;
	known: boolean;
	reviewCard: boolean;
	stalledCount?: number;
}

export interface FreestyleBarTarget {
	slug: string;
	lemma: string;
	gloss: string;
	forms: string[];
	pairGroup: number | null;
	fromDeck: boolean;
}

export interface SpeechRepair {
	yours: string;
	right: string;
	rule: string;
	lemma?: string;
	slug?: string;
}

export interface StallRescue {
	word: string;
	text: string;
	en: string;
}

export interface SpeechDebrief {
	judged: boolean;
	repairs: SpeechRepair[];
	rescue: StallRescue | null;
	model?: string;
}

export interface FreestyleLogEntry {
	mode: "freestyle";
	at: string;
	day: string;
	stage: FreestyleStageId;
	pass: 1 | 2;
	bpm: number | null;
	rhymePairs: boolean;
	activeMs: number;
	wpm: number;
	talkingShare: number;
	longestPauseMs: number;
	targetsTotal: number;
	targetsHit: number;
	missedSlugs: string[];
	xp: number;
}

export interface FreestylePlan {
	stage: FreestyleStageId;
	recommendedStage: FreestyleStageId;
	rhymePairs: boolean;
	bars: FreestyleBarTarget[];
	openers: BridgeOpener[];
	knownCount: number;
	stt: boolean;
	hasModel: boolean;
	recentRuns: number;
}

export interface FreestyleTargetMatch {
	hit: FreestyleBarTarget[];
	missed: FreestyleBarTarget[];
}

export interface FreestyleRunSummary {
	xp: number;
	wpm: number;
	activeSec: number;
	flow: FlowSummary;
	hitSlugs: string[];
	missedSlugs: string[];
	debrief: SpeechDebrief;
	recommendedStage: FreestyleStageId;
}

export function stageConfig(stage: string | undefined): FreestyleStageConfig {
	return FREESTYLE_STAGES.find((entry) => entry.id === stage) ?? FREESTYLE_STAGES[1]!;
}

export function nextStageId(stage: FreestyleStageId): FreestyleStageId | null {
	const current = stageConfig(stage);
	return FREESTYLE_STAGES.find((entry) => entry.order === current.order + 1)?.id ?? null;
}

export function barDurationMs(bpm: number | null, pass: 1 | 2): number | null {
	if (!bpm || bpm <= 0) return null;
	const effectiveBpm = pass === 2 ? Math.round(bpm * 1.15) : bpm;
	return Math.round((60_000 / effectiveBpm) * 4);
}

export function bridgeOpenersFor(languageCode: string, fallback: readonly BridgeOpener[] = []): BridgeOpener[] {
	const curated = BRIDGE_OPENERS_BY_CODE[languageCode.toLowerCase()];
	if (curated && curated.length > 0) return [...curated];
	return fallback.slice(0, 6);
}

const VOWEL_RE = /[aeiouyáäéíóôúýöüõаеёиоуыэюя]/iu;

export function rhymeTailOf(word: string, tag = "sk-SK"): string {
	const clean = word
		.normalize("NFC")
		.toLocaleLowerCase(tag)
		.replace(/[^\p{L}]/gu, "");
	if (clean.length < 2) return "";
	const chars = [...clean];
	let lastVowel = -1;
	for (let index = chars.length - 1; index >= 0; index--) {
		if (VOWEL_RE.test(chars[index]!)) {
			lastVowel = index;
			break;
		}
	}
	if (lastVowel === -1) return chars.slice(-2).join("");
	const start = Math.max(0, lastVowel - (chars.length - lastVowel <= 1 ? 1 : 0));
	return chars.slice(start).join("");
}

function sameRoot(first: string, second: string): boolean {
	const left = foldDiacritics(first.toLowerCase());
	const right = foldDiacritics(second.toLowerCase());
	if (left === right) return true;
	const sharedPrefix = Math.min(left.length, right.length, 4);
	return sharedPrefix >= 3 && left.slice(0, sharedPrefix) === right.slice(0, sharedPrefix);
}

export interface BuildDeckOptions {
	bars: number;
	rhymePairs: boolean;
	tag?: string;
	seed?: number;
	preferEasy?: boolean;
}

export function buildFreestyleDeck(
	candidates: readonly FreestyleCandidate[],
	options: BuildDeckOptions,
): FreestyleBarTarget[] {
	const tag = options.tag ?? "sk-SK";
	const random = rng(options.seed ?? Date.now());
	const usable = candidates.filter((candidate) => {
		const trimmed = candidate.lemma.trim();
		return trimmed.length >= 2 && !trimmed.includes(" ") && candidate.gloss.trim().length > 0;
	});
	if (usable.length === 0) return [];

	const knownPool = usable.filter((candidate) => candidate.known);
	const primaryPool = knownPool.length >= Math.max(options.bars, 6) ? knownPool : usable;

	const sorted = [...primaryPool].sort((left, right) => {
		const stallDelta = (right.stalledCount ?? 0) - (left.stalledCount ?? 0);
		if (stallDelta !== 0) return stallDelta;
		if (options.preferEasy) {
			if (left.reviewCard !== right.reviewCard) return left.reviewCard ? -1 : 1;
			return left.rank - right.rank;
		}
		if (left.reviewCard !== right.reviewCard) return left.reviewCard ? -1 : 1;
		return left.rank - right.rank;
	});

	const workingPool = shuffle(sorted.slice(0, Math.min(sorted.length, 160)), random);
	const chosen: FreestyleBarTarget[] = [];
	const usedSlugs = new Set<string>();

	const toTarget = (candidate: FreestyleCandidate, pairGroup: number | null): FreestyleBarTarget => ({
		slug: candidate.slug,
		lemma: candidate.lemma,
		gloss: candidate.gloss,
		forms: [...new Set([candidate.lemma, ...candidate.forms].filter(Boolean))].slice(0, 24),
		pairGroup,
		fromDeck: candidate.known,
	});

	if (options.rhymePairs && options.bars >= 2) {
		const byTail = new Map<string, FreestyleCandidate[]>();
		for (const candidate of workingPool) {
			const tail = foldDiacritics(rhymeTailOf(candidate.lemma, tag));
			if (tail.length < 2) continue;
			const bucket = byTail.get(tail) ?? [];
			bucket.push(candidate);
			byTail.set(tail, bucket);
		}

		const buckets = shuffle(
			[...byTail.values()].filter((bucket) => bucket.length >= 2),
			random,
		);

		let pairIndex = 0;
		for (const bucket of buckets) {
			if (chosen.length + 2 > options.bars) break;
			const first = bucket.find((candidate) => !usedSlugs.has(candidate.slug));
			if (!first) continue;
			const second = bucket.find(
				(candidate) =>
					!usedSlugs.has(candidate.slug) && candidate.slug !== first.slug && !sameRoot(first.lemma, candidate.lemma),
			);
			if (!second) continue;
			pairIndex++;
			usedSlugs.add(first.slug);
			usedSlugs.add(second.slug);
			chosen.push(toTarget(first, pairIndex), toTarget(second, pairIndex));
		}
	}

	const stalledFirst = [...sorted.filter((candidate) => (candidate.stalledCount ?? 0) > 0), ...workingPool];
	for (const candidate of stalledFirst) {
		if (chosen.length >= options.bars) break;
		if (usedSlugs.has(candidate.slug)) continue;
		usedSlugs.add(candidate.slug);
		chosen.push(toTarget(candidate, null));
	}

	return chosen.slice(0, options.bars);
}

function tokenizeNormalized(text: string, tag: string): { exact: Set<string>; folded: Set<string> } {
	const lowered = text.normalize("NFC").toLocaleLowerCase(tag);
	const tokens = lowered.match(/[\p{L}\p{N}]+/gu) ?? [];
	const exact = new Set<string>(tokens);
	const folded = new Set<string>(tokens.map((token) => foldDiacritics(token)));
	return { exact, folded };
}

export function matchFreestyleTargets(
	transcript: string,
	targets: readonly FreestyleBarTarget[],
	tag = "sk-SK",
): FreestyleTargetMatch {
	if (!transcript.trim()) return { hit: [], missed: [...targets] };
	const { exact, folded } = tokenizeNormalized(transcript, tag);
	const foldedList = [...folded];
	const hit: FreestyleBarTarget[] = [];
	const missed: FreestyleBarTarget[] = [];

	for (const target of targets) {
		const forms = [target.lemma, ...target.forms];
		let matched = false;
		for (const form of forms) {
			const normalizedForm = form.normalize("NFC").toLocaleLowerCase(tag).trim();
			if (!normalizedForm) continue;
			const foldedForm = foldDiacritics(normalizedForm);
			if (exact.has(normalizedForm) || folded.has(foldedForm)) {
				matched = true;
				break;
			}
		}
		if (!matched) {
			const foldedLemma = foldDiacritics(target.lemma.normalize("NFC").toLocaleLowerCase(tag).trim());
			if (foldedLemma.length >= 4) {
				const stem = foldedLemma.slice(0, -1);
				if (foldedList.some((token) => token.startsWith(stem))) {
					matched = true;
				}
			}
		}
		if (matched) hit.push(target);
		else missed.push(target);
	}

	return { hit, missed };
}

export function recommendFreestyleStage(
	history: readonly FreestyleLogEntry[],
	current: FreestyleStageId = "build",
): FreestyleStageId {
	if (history.length === 0) return current;
	const latest = history[history.length - 1]!;
	const activeStage = latest.stage;
	const atStage = history.filter((entry) => entry.stage === activeStage).slice(-2);
	if (atStage.length < 2) return activeStage;
	const masteredBoth = atStage.every((entry) => {
		const hitRatio = entry.targetsTotal > 0 ? entry.targetsHit / entry.targetsTotal : 1;
		return entry.talkingShare >= 0.8 && hitRatio >= 0.75 && entry.longestPauseMs <= 3000;
	});
	if (!masteredBoth) return activeStage;
	return nextStageId(activeStage) ?? activeStage;
}

export function freestyleXp(input: {
	activeSec: number;
	targetsHit: number;
	targetsTotal: number;
	pass: 1 | 2;
}): number {
	if (input.activeSec < 8) return 0;
	const base = input.pass === 2 ? 10 : 15;
	const hitRatio = input.targetsTotal > 0 ? input.targetsHit / input.targetsTotal : 0;
	const targetBonus = Math.round(hitRatio * 8);
	return base + targetBonus;
}

export function parseSpeechDebrief(raw: string): SpeechDebrief | null {
	const trimmed = raw.trim();
	const start = trimmed.indexOf("{");
	const end = trimmed.lastIndexOf("}");
	if (start === -1 || end <= start) return null;
	try {
		const parsed = JSON.parse(trimmed.slice(start, end + 1)) as {
			repairs?: unknown;
			rescue?: unknown;
		};
		const repairs: SpeechRepair[] = Array.isArray(parsed.repairs)
			? parsed.repairs
					.filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
					.map((item) => ({
						yours: typeof item.yours === "string" ? item.yours.trim() : "",
						right: typeof item.right === "string" ? item.right.trim() : "",
						rule: typeof item.rule === "string" ? item.rule.trim() : "",
						...(typeof item.lemma === "string" && item.lemma.trim() ? { lemma: item.lemma.trim() } : {}),
					}))
					.filter((item) => item.yours.length > 0 && item.right.length > 0 && item.yours !== item.right)
					.slice(0, 3)
			: [];
		let rescue: StallRescue | null = null;
		if (parsed.rescue && typeof parsed.rescue === "object") {
			const candidate = parsed.rescue as Record<string, unknown>;
			const word = typeof candidate.word === "string" ? candidate.word.trim() : "";
			const text = typeof candidate.text === "string" ? candidate.text.trim() : "";
			const en = typeof candidate.en === "string" ? candidate.en.trim() : "";
			if (word && text && en) rescue = { word, text, en };
		}
		return { judged: true, repairs, rescue };
	} catch {
		return null;
	}
}
