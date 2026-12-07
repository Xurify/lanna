import { loadLexicon, type Lexicon } from "../agent/lexicon.ts";
import {
	addMinutes,
	bridgeOpenersFor,
	buildFreestyleDeck,
	dayKey,
	entryLemma,
	freestyleXp,
	matchFreestyleTargets,
	parseSpeechDebrief,
	recommendFreestyleStage,
	spokenWordsPerMinute,
	stageConfig,
	type BridgeOpener,
	type FreestyleBarTarget,
	type FreestyleCandidate,
	type FreestyleLogEntry,
	type FreestylePlan,
	type FreestyleStageId,
	type SpeechDebrief,
} from "../core/index.ts";
import { appendLessonLog, ensureReadmes } from "../store/corpus.ts";
import { progressStore } from "../store/progress.ts";
import { reviewStore } from "../store/review.ts";
import { fluencyStore } from "../store/speak.ts";
import { activeLanguage } from "./active-language.ts";
import { fillerKit } from "./fillers.ts";
import { progressSummary, type ProgressSummary } from "./lesson.ts";
import { sttEngine } from "./speak.ts";
import { knownWords } from "./reading.ts";
import { hasStoryModel, loadStoryEngine } from "./story-engine.ts";

export interface FreestylePlanOptions {
	stage?: FreestyleStageId;
	rhymePairs?: boolean;
	seed?: number;
}

export interface FreestyleCompleteInput {
	stage: FreestyleStageId;
	pass: 1 | 2;
	bpm: number | null;
	rhymePairs: boolean;
	activeSec: number;
	talkingShare: number;
	longestPauseMs: number;
	transcript: string;
	targets: FreestyleBarTarget[];
	tz?: number;
}

export interface FreestyleCompleteOptions {
	now?: Date;
	judge?: boolean;
}

export interface FreestyleCompleteOutcome {
	xp: number;
	wpm: number;
	activeSec: number;
	hitSlugs: string[];
	missedSlugs: string[];
	debrief: SpeechDebrief;
	recommendedStage: FreestyleStageId;
	summary: ProgressSummary;
}

export interface ReviewPassageInput {
	transcript: string;
	targetWords?: readonly string[];
	missedWords?: readonly string[];
	longestPauseMs?: number;
	judge?: boolean;
}

function freestyleHistory(): FreestyleLogEntry[] {
	return fluencyStore.list().filter((entry): entry is FreestyleLogEntry => entry.mode === "freestyle");
}

function stalledCountsFrom(history: readonly FreestyleLogEntry[]): Map<string, number> {
	const counts = new Map<string, number>();
	for (const entry of history.slice(-10)) {
		for (const slug of entry.missedSlugs) {
			counts.set(slug, (counts.get(slug) ?? 0) + 1);
		}
	}
	return counts;
}

function candidatesFromLexicon(
	lexicon: Lexicon,
	stalled: ReadonlyMap<string, number>,
): {
	candidates: FreestyleCandidate[];
	knownCount: number;
} {
	const knownSet = knownWords(lexicon).known;
	const reviewCards = new Set(Object.values(reviewStore.readCards()).map((card) => card.slug));
	const candidates: FreestyleCandidate[] = [];

	for (const entry of lexicon.entries) {
		const lemma = entryLemma(entry).trim();
		const gloss = (entry.en ?? "").trim();
		if (!lemma || !gloss || lemma.includes(" ")) continue;
		const forms = [...(entry.forms ?? []), ...(entry.declension?.singular ?? []), ...(entry.declension?.plural ?? [])];
		const isKnown = knownSet.has(entry.slug) || reviewCards.has(entry.slug);
		candidates.push({
			slug: entry.slug,
			lemma,
			gloss,
			forms,
			rank: entry.rank ?? 99_999,
			known: isKnown,
			reviewCard: reviewCards.has(entry.slug),
			stalledCount: stalled.get(entry.slug) ?? 0,
		});
	}

	return { candidates, knownCount: knownSet.size };
}

function fallbackOpenersFromFillers(): BridgeOpener[] {
	const kit = fillerKit();
	if (!kit) return [];
	return kit.entries
		.filter((entry) => entry.job === "time" || entry.job === "rephrase")
		.slice(0, 6)
		.map((entry) => ({ text: `${entry.sk}…`, en: `${entry.en}…` }));
}

export function freestylePlan(options: FreestylePlanOptions = {}): FreestylePlan {
	const language = activeLanguage();
	const history = freestyleHistory();
	const recommendedStage = recommendFreestyleStage(history, "build");
	const config = stageConfig(options.stage ?? recommendedStage);
	const rhymePairs = options.rhymePairs ?? config.rhymePairsDefault;
	const lexicon = loadLexicon();
	const stalled = stalledCountsFrom(history);

	let bars: FreestyleBarTarget[] = [];
	let knownCount = 0;
	if (lexicon) {
		const extracted = candidatesFromLexicon(lexicon, stalled);
		knownCount = extracted.knownCount;
		bars = buildFreestyleDeck(extracted.candidates, {
			bars: config.bars,
			rhymePairs,
			tag: language.tag,
			seed: options.seed ?? Date.now(),
			preferEasy: config.id === "build" || config.id === "steady",
		});
	}

	const openers = bridgeOpenersFor(language.code, fallbackOpenersFromFillers());

	return {
		stage: config.id,
		recommendedStage,
		rhymePairs,
		bars,
		openers,
		knownCount,
		stt: sttEngine() !== null,
		hasModel: hasStoryModel(),
		recentRuns: history.length,
	};
}

function debriefSystemPrompt(languageEnglish: string): string {
	return `You review a short, unscripted spoken monologue by a learner of ${languageEnglish}. The text comes from speech-to-text, so ignore punctuation and tiny transcription artifacts. Answer with ONE JSON object and nothing else (no markdown, no code fences):

{"repairs":[{"yours":"<short phrase with the real slip>","right":"<same phrase fixed naturally in ${languageEnglish}>","rule":"<rule in at most 12 words>","lemma":"<dictionary form of the key word>"}],"rescue":{"word":"<one missed target word>","text":"<one short, simple natural sentence in ${languageEnglish} using that word>","en":"<plain English translation>"}}

Rules:
- At most 3 items in "repairs", highest impact first (case, verb form, aspect, word order, awkward literal phrasing).
- Never flag diacritic-only typos or transcription glitches.
- Keep "right" close to what the learner tried to say.
- If no clear grammatical or phrasing slip exists, return "repairs": [].
- Include "rescue" only when missed target words were provided; otherwise set "rescue": null.`;
}

function attachLexiconSlugs(debrief: SpeechDebrief, lexicon: Lexicon | null, tag: string): SpeechDebrief {
	if (!lexicon || debrief.repairs.length === 0) return debrief;
	return {
		...debrief,
		repairs: debrief.repairs.map((repair) => {
			if (!repair.lemma) return repair;
			const lower = repair.lemma.toLocaleLowerCase(tag);
			const entry = lexicon.byForm.get(lower)?.[0] ?? lexicon.byFolded.get(lower)?.[0];
			return entry ? { ...repair, slug: entry.slug } : repair;
		}),
	};
}

export async function reviewSpokenPassage(input: ReviewPassageInput): Promise<SpeechDebrief> {
	const transcript = input.transcript.trim();
	const words = transcript.match(/[\p{L}\p{N}]+/gu) ?? [];
	if (input.judge === false || words.length < 4) {
		return { judged: false, repairs: [], rescue: null };
	}
	const engine = await loadStoryEngine();
	if (!engine) {
		return { judged: false, repairs: [], rescue: null };
	}

	const language = activeLanguage();
	const level = progressStore.read().goal?.level ?? "A2";
	const missedList = (input.missedWords ?? []).filter(Boolean).slice(0, 4);
	const targetList = (input.targetWords ?? []).filter(Boolean).slice(0, 12);

	const promptLines = [
		`Learner level: ${level}`,
		...(targetList.length > 0 ? [`Target words: ${targetList.join(", ")}`] : []),
		...(missedList.length > 0 ? [`Missed target words (pick one for rescue): ${missedList.join(", ")}`] : []),
		...(input.longestPauseMs && input.longestPauseMs >= 2000
			? [`Longest pause: ${(input.longestPauseMs / 1000).toFixed(1)} s`]
			: []),
		`Transcript: ${transcript}`,
	];

	try {
		const { runSubagent } = await import("../agent/subagents/pi-run.ts");
		const { text } = await runSubagent([], {
			role: "researcher",
			engine: engine.engine,
			systemPrompt: debriefSystemPrompt(language.english),
			prompt: promptLines.join("\n"),
			maxTurns: 1,
		});
		const parsed = parseSpeechDebrief(text);
		if (!parsed) return { judged: false, repairs: [], rescue: null };
		const withSlugs = attachLexiconSlugs(parsed, loadLexicon(), language.tag);
		return { ...withSlugs, model: engine.model };
	} catch (error) {
		console.warn("[freestyle] debrief model failed:", error instanceof Error ? error.message : error);
		return { judged: false, repairs: [], rescue: null };
	}
}

export async function completeFreestyle(
	input: FreestyleCompleteInput,
	options: FreestyleCompleteOptions = {},
): Promise<FreestyleCompleteOutcome> {
	const now = options.now ?? new Date();
	const language = activeLanguage();
	const config = stageConfig(input.stage);
	const activeSec = Math.max(0, Math.round(input.activeSec));
	const activeMs = activeSec * 1000;
	const transcript = input.transcript.trim();
	const targets = input.targets.slice(0, 16);

	const matched = matchFreestyleTargets(transcript, targets, language.tag);
	const hitSlugs = matched.hit.map((target) => target.slug);
	const missedSlugs = matched.missed.map((target) => target.slug);
	const wpm = spokenWordsPerMinute(transcript, activeMs);
	const xp = freestyleXp({
		activeSec,
		targetsHit: hitSlugs.length,
		targetsTotal: targets.length,
		pass: input.pass,
	});
	const talkingShare = Math.min(1, Math.max(0, Number.isFinite(input.talkingShare) ? input.talkingShare : 0));
	const longestPauseMs = Math.max(0, Math.round(Number.isFinite(input.longestPauseMs) ? input.longestPauseMs : 0));

	const progress = progressStore.read();
	const key = dayKey(now, input.tz);
	const day = (progress.days[key] ??= { xp: 0, lessons: 0, reps: 0, reviews: 0 });
	day.speaks = (day.speaks ?? 0) + 1;
	day.xp += xp;
	addMinutes(day, "speak", activeMs);
	progress.xp += xp;
	progressStore.write(progress);

	const logEntry: FreestyleLogEntry = {
		mode: "freestyle",
		at: now.toISOString(),
		day: key,
		stage: config.id,
		pass: input.pass,
		bpm: input.bpm,
		rhymePairs: input.rhymePairs,
		activeMs,
		wpm,
		talkingShare,
		longestPauseMs,
		targetsTotal: targets.length,
		targetsHit: hitSlugs.length,
		missedSlugs,
		xp,
	};
	fluencyStore.append(logEntry);
	ensureReadmes();

	try {
		appendLessonLog({
			id: `freestyle-${now.getTime().toString(36)}`,
			at: now.toISOString(),
			day: key,
			unit: `freestyle:${config.id}`,
			mode: "speak",
			ms: activeMs,
			xp,
			correct: hitSlugs.length,
			total: Math.max(1, targets.length),
			perfect: targets.length > 0 && hitSlugs.length === targets.length,
			queued: [],
			reps: [],
		});
	} catch (error) {
		console.warn("[freestyle] could not append lesson log:", error instanceof Error ? error.message : error);
	}

	const debrief = await reviewSpokenPassage({
		transcript,
		targetWords: targets.map((target) => target.lemma),
		missedWords: matched.missed.map((target) => target.lemma),
		longestPauseMs,
		judge: options.judge,
	});

	const updatedHistory = freestyleHistory();
	const recommendedStage = recommendFreestyleStage(updatedHistory, config.id);

	return {
		xp,
		wpm,
		activeSec,
		hitSlugs,
		missedSlugs,
		debrief,
		recommendedStage,
		summary: progressSummary(input.tz, now),
	};
}
