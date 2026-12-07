/**
 * Meaning questions with wrong answers worth reading (Lanna,
 * 2026-10-30). A lesson's meaning reps come out of the
 * local builders with length-matched wrong meanings, which a learner can rule
 * out without knowing a word of the language. This swaps them for close ones:
 *
 *   cached near-miss → close dictionary neighbors → (the old options)
 *
 * and, only when a sentence has fewer than two close ones, asks the cheap
 * model once for two near-misses, in one batch for the whole plan, kept on
 * disk (src/store/distractors.ts). The wait is capped; past the cap the
 * plan goes out with what the dictionary gave and the model's answer is kept
 * for next time. No model configured: dictionary neighbors only.
 */

import { activeProfile } from "../../config.ts";
import { loadLexicon, type Lexicon } from "../agent/lexicon.ts";
import { processWide } from "../core/process-wide.ts";
import { progressStore } from "../store/progress.ts";
import type { PiEngine } from "../agent/models.ts";
import { buildNeighborIndex, chooseOptions, neighbors, type NeighborIndex } from "../core/distractors.ts";
import { allUnits, rng, type LessonPlan, type UnitId, type UnitStage } from "../core/lesson.ts";
import { bridgeLanguages, parallelsOn } from "../core/onboarding.ts";
import { distractorStore, type NearMiss } from "../store/distractors.ts";
import { exampleText } from "../core/review.ts";
import { sentenceKey } from "../core/word-card.ts";
import { loadStoryEngine } from "./story-engine.ts";
import { activeLanguage } from "./active-language.ts";
import { applyKnownToLesson, lessonFor, lessonSeed } from "./lesson.ts";
import { withOpenMixups } from "./mixups.ts";
import type { AtlasGender } from "../core/grammar.ts";

/** Close wrong options a sentence should have before the model is asked. */
const WANT_CLOSE = 2;
const BATCH_MAX = 16;
const DEFAULT_WAIT_MS = 6_000;

function distractorSystem(name: string = activeLanguage().english): string {
	return `You write wrong answers for a multiple-choice question inside a ${name} learning app. You answer with ONE JSON object and nothing else: {"near": [["...", "..."], ["...", "..."]]} — one pair per sentence, in the same order, the same count.

For each ${name} sentence you get its right English translation. Write exactly TWO wrong English translations that a learner who misread ONE thing would pick:
- Change a single detail that the ${name} carries in a word form or ending: who (I, you, he, we, they), number, tense, polarity (is, is not), question or statement, who does what to whom.
- Keep every other word the same, with the same length and style as the right one.
- Each must be clearly wrong for the ${name} sentence, never another valid translation of it.
- The two wrong ones must differ from each other.`;
}

const neighborResultsCache = processWide("server.distractors.neighborResults", () => ({
	lexicon: null as Lexicon | null,
	byTranslation: new Map<string, ReturnType<typeof neighbors>>(),
}));

function cachedNeighbors(lexicon: Lexicon, index: NeighborIndex, translation: string): ReturnType<typeof neighbors> {
	if (neighborResultsCache.lexicon !== lexicon) {
		neighborResultsCache.lexicon = lexicon;
		neighborResultsCache.byTranslation.clear();
	}
	let cached = neighborResultsCache.byTranslation.get(translation);
	if (!cached) {
		cached = neighbors(index, translation);
		if (neighborResultsCache.byTranslation.size > 4000) neighborResultsCache.byTranslation.clear();
		neighborResultsCache.byTranslation.set(translation, cached);
	}
	return cached;
}

let translationsFor: { lexicon: Lexicon; bySentence: Map<string, string[]> } | null = null;

/** Every translation the dictionary gives a sentence, across the entries that share it. */
function sentenceTranslations(lexicon: Lexicon, sentence: string): string[] {
	if (translationsFor?.lexicon !== lexicon) {
		const bySentence = new Map<string, string[]>();
		for (const e of lexicon.entries)
			for (const x of e.examples) {
				if (x.rejected || !x.en) continue;
				const k = sentenceKey(exampleText(x));
				bySentence.set(k, [...(bySentence.get(k) ?? []), x.en]);
			}
		translationsFor = { lexicon, bySentence };
	}
	return translationsFor.bySentence.get(sentenceKey(sentence)) ?? [];
}

let indexFor: { lexicon: Lexicon; index: NeighborIndex } | null = null;

function neighborIndex(lexicon: Lexicon): NeighborIndex {
	if (indexFor?.lexicon !== lexicon) {
		indexFor = {
			lexicon,
			index: buildNeighborIndex(
				lexicon.entries.flatMap((e) => e.examples.filter((x) => !x.rejected).map((x) => x.en ?? "")),
			),
		};
	}
	return indexFor.index;
}

interface BetterOptionsOptions {
	/** Test seam: a scripted engine replaces the cheap slot's. */
	engine?: PiEngine;
	model?: string;
	/** Longest the plan waits for the model; the answer is kept regardless. */
	waitMs?: number;
	seed?: number;
}

interface OptionItem {
	sentence: string;
	translation: string;
	options?: string[];
}

const inFlight = new Set<string>();

export function parseNearMisses(text: string, count: number): string[][] | null {
	const start = text.indexOf("{");
	const end = text.lastIndexOf("}");
	if (start < 0 || end <= start) return null;
	try {
		const raw = (JSON.parse(text.slice(start, end + 1)) as { near?: unknown }).near;
		if (!Array.isArray(raw) || raw.length !== count) return null;
		return raw.map((p) =>
			Array.isArray(p)
				? p.filter((s): s is string => typeof s === "string" && s.trim().length > 0).map((s) => s.trim())
				: [],
		);
	} catch {
		return null;
	}
}

async function writeNearMisses(
	need: readonly OptionItem[],
	resolved: { engine: PiEngine; model: string },
): Promise<void> {
	const input = { in: 0, out: 0 };
	const prompt = `Sentences (${activeLanguage().english} — right English translation):\n${JSON.stringify(need.map((n) => [n.sentence, n.translation]))}\n\nReturn {"near": [...]} with ${need.length} pairs.`;
	const { runSubagent } = await import("../agent/subagents/pi-run.ts");
	const { text } = await runSubagent([], {
		role: "researcher",
		engine: resolved.engine,
		systemPrompt: distractorSystem(),
		prompt,
		maxTurns: 1,
		onUsage: (u) => {
			input.in += u.input;
			input.out += u.output;
		},
	});
	const pairs = parseNearMisses(text, need.length);
	if (!pairs) return;
	const now = new Date().toISOString();
	const tokens = { input: Math.round(input.in / need.length), output: Math.round(input.out / need.length) };
	const kept: NearMiss[] = [];
	need.forEach((n, i) => {
		const own = n.translation.trim().toLowerCase();
		const near = [...new Set(pairs[i]!.filter((s) => s.toLowerCase() !== own))].slice(0, 2);
		if (near.length > 0)
			kept.push({ sk: n.sentence, en: n.translation, near, model: resolved.model, createdAt: now, tokens });
	});
	distractorStore.append(kept);
}

export async function betterOptions(items: readonly OptionItem[], opts: BetterOptionsOptions = {}): Promise<void> {
	const lexicon = loadLexicon();
	if (!lexicon || items.length === 0) return;
	const index = neighborIndex(lexicon);
	const neighborsFor = (translation: string) => cachedNeighbors(lexicon, index, translation);
	const rand = rng(opts.seed ?? Date.now());
	const choose = (item: OptionItem) => {
		const near = distractorStore.get(item.sentence)?.near ?? [];
		const wrong = (item.options ?? []).filter(
			(option) => option.trim().toLowerCase() !== item.translation.trim().toLowerCase(),
		);
		return chooseOptions(
			item.translation,
			near,
			neighborsFor(item.translation),
			wrong,
			rand,
			3,
			sentenceTranslations(lexicon, item.sentence),
		);
	};
	const weak = items.filter(
		(item) =>
			item.translation &&
			choose(item).close < WANT_CLOSE &&
			!distractorStore.get(item.sentence) &&
			!inFlight.has(item.sentence),
	);
	const resolved = opts.engine
		? { engine: opts.engine, model: opts.model ?? "faux:faux" }
		: weak.length > 0
			? await loadStoryEngine()
			: null;
	if (resolved && weak.length > 0) {
		const need = [...new Map(weak.map((item) => [item.sentence, item])).values()].slice(0, BATCH_MAX);
		for (const item of need) inFlight.add(item.sentence);
		const job = writeNearMisses(need, resolved)
			.catch((error) =>
				console.warn("[distractors] near-misses failed:", error instanceof Error ? error.message : error),
			)
			.finally(() => {
				for (const item of need) inFlight.delete(item.sentence);
			});
		await Promise.race([
			job,
			new Promise<void>((resolve) => setTimeout(resolve, opts.waitMs ?? DEFAULT_WAIT_MS).unref?.()),
		]);
	}
	for (const item of items) if (item.translation) item.options = choose(item).options;
}

const unitLessonCache = processWide(
	"server.distractors.unitLesson",
	() => new Map<string, { stamp: string; plan: LessonPlan }>(),
);

function lessonProgressStamp(unit: UnitId, gender?: AtlasGender): string {
	const progress = progressStore.readSnapshot().record;
	const unitRecord = progress.units[unit];
	const unitPart = unitRecord
		? `${unitRecord.lessons}:${unitRecord.reps}:${unitRecord.correct}:${gender ? "" : JSON.stringify(unitRecord.byGender ?? null)}`
		: "none";
	const recentPart = `${progress.recent.length}:${progress.recent[progress.recent.length - 1] ?? ""}`;
	const bridgesPart = parallelsOn(progress.goal) ? bridgeLanguages(progress.goal).join(",") : "";
	const info = allUnits().find((candidate) => candidate.id === unit);
	let grammarPart = "";
	if (info && info.kind !== "words" && info.kind !== "pairs" && !info.union && !info.pattern && !gender) {
		grammarPart = allUnits()
			.filter(
				(candidate) =>
					candidate.kind !== "words" && candidate.kind !== "pairs" && !candidate.union && !candidate.pattern,
			)
			.map((candidate) => ((progress.units[candidate.id]?.lessons ?? 0) > 0 ? "1" : "0"))
			.join("");
	}
	return `${unitPart}|${recentPart}|${bridgesPart}|${grammarPart}`;
}

export async function unitLesson(
	unit: UnitId,
	opts: { gender?: AtlasGender; stage?: UnitStage; warmup?: boolean; waitMs?: number } = {},
): Promise<LessonPlan> {
	const seed = lessonSeed(unit, opts.gender);
	const profile = activeProfile();
	const cacheKey = `${profile}|${unit}|${opts.gender ?? ""}|${opts.stage ?? ""}|${opts.warmup ? "warmup" : ""}`;
	const stamp = `${seed}:${lessonProgressStamp(unit, opts.gender)}`;
	const cached = unitLessonCache.get(cacheKey);
	if (cached && cached.stamp === stamp) {
		const isPairs = allUnits().find((candidate) => candidate.id === unit)?.kind === "pairs";
		const cloned: LessonPlan = {
			...cached.plan,
			items: cached.plan.items.map((item) => {
				if (isPairs) return { ...item };
				const { pair: _previousPair, ...rest } = item;
				return rest;
			}),
		};
		return isPairs ? applyKnownToLesson(cloned) : withOpenMixups(applyKnownToLesson(cloned));
	}
	const plan = await lessonWithBetterOptions(lessonFor(unit, seed, opts), { seed, waitMs: opts.waitMs });
	if (inFlight.size === 0) {
		unitLessonCache.set(cacheKey, { stamp, plan });
	}
	return plan;
}

/** A lesson plan with its meaning reps' options made close. */
export async function lessonWithBetterOptions(plan: LessonPlan, opts?: BetterOptionsOptions): Promise<LessonPlan> {
	await betterOptions(
		plan.items.filter((i) => i.kind === "meaning"),
		opts,
	);
	return plan;
}
