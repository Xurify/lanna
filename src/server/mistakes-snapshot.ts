import { analyzeChats } from "../core/chat-analysis.ts";
import { analyzeListening } from "../core/listen-analysis.ts";
import { listenGuideFacts, type ListenGuideRecord } from "../core/listen-guide.ts";
import { analyzeMistakes, digest, guideFacts, type MistakeAnalysis, type MistakesReport } from "../core/mistakes.ts";
import type { UnitId } from "../core/lesson.ts";
import { analyzeWriting } from "../core/writing-analysis.ts";
import { readWrittenTexts } from "../store/written-texts.ts";
import { readChatAnswers } from "../store/chat-answers.ts";
import { readLessonLog } from "../store/corpus.ts";
import { analysisStore, type GuideRecord } from "../store/analysis.ts";
import { progressStore } from "../store/progress.ts";
import { aiStatus } from "./ai-status.ts";
import { activeHardWords } from "./hard-words.ts";

export type { MistakesReport };

const SNAPSHOT_MAX_AGE_MS = 6 * 3_600_000;

export function mistakesReportOf(
	analysis: MistakeAnalysis,
	guide: GuideRecord | null,
	listenGuide: ListenGuideRecord | null = null,
): MistakesReport {
	const hardwords = activeHardWords();
	const withHard: MistakeAnalysis = {
		...analysis,
		hardwords: hardwords.length,
		...(hardwords.length ? { hardwordsSample: hardwords.slice(0, 3).map((w) => w.lemma) } : {}),
	};
	return {
		analysis: withHard,
		guide,
		guideCurrent: !!guide && guide.digest === digest(guideFacts(analysis)),
		listenGuide,
		listenGuideCurrent:
			!!listenGuide && !!analysis.listening && listenGuide.digest === digest(listenGuideFacts(analysis.listening)),
		ai: aiStatus("strong"),
	};
}

export function mistakesReport(now = new Date()): MistakesReport {
	const saved = analysisStore.readSnapshot().file;
	if (saved.analysis) return mistakesReportOf(saved.analysis, saved.guide, saved.listenGuide ?? null);
	return analyzeNow(now);
}

export function analyzeNow(now = new Date()): MistakesReport {
	const log = readLessonLog();
	const analysis = {
		...analyzeMistakes(log, progressStore.read().mixups, now),
		listening: analyzeListening(log, now),
		chat: analyzeChats(readChatAnswers(), now),
		writing: analyzeWriting(readWrittenTexts()),
	};
	const { guide, listenGuide } = analysisStore.read();
	analysisStore.write({ analysis, guide, listenGuide });
	return mistakesReportOf(analysis, guide, listenGuide ?? null);
}

export function refreshChatSnapshot(now = new Date()): void {
	const saved = analysisStore.read();
	if (!saved.analysis) return;
	analysisStore.write({ ...saved, analysis: { ...saved.analysis, chat: analyzeChats(readChatAnswers(), now) } });
}

export function refreshWritingSnapshot(now = new Date()): void {
	const saved = analysisStore.read();
	if (!saved.analysis) {
		analyzeNow(now);
		return;
	}
	analysisStore.write({ ...saved, analysis: { ...saved.analysis, writing: analyzeWriting(readWrittenTexts()) } });
}

export function refreshSnapshotIfStale(now = new Date()): void {
	try {
		const saved = analysisStore.read().analysis;
		if (!saved || now.getTime() - Date.parse(saved.at) >= SNAPSHOT_MAX_AGE_MS) analyzeNow(now);
	} catch (err) {
		console.warn("[mistakes] could not refresh the snapshot:", err instanceof Error ? err.message : err);
	}
}

export function slippingUnits(): UnitId[] {
	const units = analysisStore.readSnapshot().file.analysis?.units ?? [];
	return units
		.filter((unit) => unit.trend === "worse")
		.sort((left, right) => (left.recent ?? 1) - (right.recent ?? 1))
		.map((unit) => unit.unit as UnitId);
}
