import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import type { StoryUsage } from "../core/reading.ts";
import type { EstimateRange, WordCheckMarker, WordCheckVerdict } from "../core/word-estimate.ts";
import {
	appendJsonlCached,
	invalidateFileCache,
	readJsonCached,
	readJsonlCached,
	writeJsonAtomicCached,
} from "./file-cache.ts";

export interface WordCheckAnswerRecord {
	at: string;
	session: string;
	slug: string;
	lemma: string;
	rank: number;
	typed: string | null;
	verdict: WordCheckVerdict;
	markedBy?: WordCheckMarker;
	note?: string;
	ms?: number;
}

export interface WordCheckSessionRecord {
	id: string;
	startedAt: string;
	endedAt: string;
	answered: number;
	known: number;
	unchecked: number;
	before: EstimateRange;
	after: EstimateRange;
	measured: boolean;
	activeMs?: number;
	usage?: StoryUsage;
}

export interface OpenWordCheck {
	id: string;
	startedAt: string;
	seed: number;
	before: EstimateRange;
	asked: string[];
	pending?: { slug: string };
	usage: StoryUsage;
}

export interface EstimateDay extends EstimateRange {
	review: number;
	marked: number;
	checked: number;
	inferred: number;
	answers: number;
}

export interface MeaningJudgementRecord {
	accepted: boolean;
	note: string;
	model: string;
	at: string;
}

interface HistoryFile {
	days: Record<string, EstimateDay>;
}

const DIR = () => path.join(PATHS.data, "word-check");
const ANSWERS = () => path.join(DIR(), "answers.jsonl");
const SESSIONS = () => path.join(DIR(), "sessions.jsonl");
const OPEN = () => path.join(DIR(), "open.json");
const HISTORY = () => path.join(DIR(), "history.json");
const JUDGEMENTS = () => path.join(DIR(), "judgements.json");

export const wordCheckStore = {
	answersSnapshot(): { entries: readonly WordCheckAnswerRecord[]; generation: number } {
		const result = readJsonlCached<WordCheckAnswerRecord>(ANSWERS());
		return { entries: result.entries, generation: result.generation };
	},
	answers(): WordCheckAnswerRecord[] {
		return [...this.answersSnapshot().entries];
	},
	appendAnswer(answer: WordCheckAnswerRecord): void {
		appendJsonlCached(ANSWERS(), answer);
	},
	sessionsSnapshot(): { entries: readonly WordCheckSessionRecord[]; generation: number } {
		const result = readJsonlCached<WordCheckSessionRecord>(SESSIONS());
		return { entries: result.entries, generation: result.generation };
	},
	sessions(): WordCheckSessionRecord[] {
		return [...this.sessionsSnapshot().entries];
	},
	appendSession(session: WordCheckSessionRecord): void {
		appendJsonlCached(SESSIONS(), session);
	},
	open(): OpenWordCheck | null {
		const cached = readJsonCached<OpenWordCheck | null>(
			OPEN(),
			(raw) => JSON.parse(raw) as OpenWordCheck,
			() => null,
		).value;
		return cached ? structuredClone(cached) : null;
	},
	putOpen(check: OpenWordCheck): void {
		writeJsonAtomicCached(OPEN(), JSON.stringify(check, null, "\t"), structuredClone(check));
	},
	closeOpen(): void {
		const file = OPEN();
		fs.rmSync(file, { force: true });
		invalidateFileCache(file);
	},
	historySnapshot(): { days: Readonly<Record<string, EstimateDay>>; generation: number } {
		const result = readJsonCached<HistoryFile>(
			HISTORY(),
			(raw) => JSON.parse(raw) as HistoryFile,
			() => ({ days: {} }),
		);
		return { days: result.value.days ?? {}, generation: result.generation };
	},
	history(): Record<string, EstimateDay> {
		return structuredClone(this.historySnapshot().days);
	},
	putDay(day: string, snapshot: EstimateDay): void {
		const days = wordCheckStore.history();
		const before = days[day];
		if (before && JSON.stringify(before) === JSON.stringify(snapshot)) return;
		const next: HistoryFile = { days: { ...days, [day]: snapshot } };
		writeJsonAtomicCached(HISTORY(), JSON.stringify(next, null, "\t"), structuredClone(next));
	},
	judgements(): Record<string, MeaningJudgementRecord> {
		const cached = readJsonCached<Record<string, MeaningJudgementRecord>>(
			JUDGEMENTS(),
			(raw) => JSON.parse(raw) as Record<string, MeaningJudgementRecord>,
			() => ({}),
		).value;
		return structuredClone(cached);
	},
	putJudgement(key: string, judgement: MeaningJudgementRecord): void {
		const next = { ...wordCheckStore.judgements(), [key]: judgement };
		writeJsonAtomicCached(JUDGEMENTS(), JSON.stringify(next, null, "\t"), structuredClone(next));
	},
};

type MeasuredVocabulary = { size: number; at: string; reliable: boolean };

export function latestMeasuredVocabulary(
	fromLevelCheck: MeasuredVocabulary | undefined,
): MeasuredVocabulary | undefined {
	const sessions = wordCheckStore.sessionsSnapshot().entries;
	let lastCheck: WordCheckSessionRecord | undefined;
	for (let index = sessions.length - 1; index >= 0; index--) {
		if (sessions[index]!.measured) {
			lastCheck = sessions[index];
			break;
		}
	}
	if (!lastCheck) return fromLevelCheck;
	if (fromLevelCheck && fromLevelCheck.at > lastCheck.endedAt) return fromLevelCheck;
	return { size: lastCheck.after.total, at: lastCheck.endedAt, reliable: true };
}
