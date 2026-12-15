import path from "node:path";
import { PATHS } from "../../config.ts";
import type { ListenGuideRecord } from "../core/listen-guide.ts";
import type { GuideRecord, MistakeAnalysis } from "../core/mistakes.ts";
import { readJsonCached, writeJsonAtomicCached } from "./file-cache.ts";

export type { GuideRecord };

interface AnalysisFile {
	analysis: MistakeAnalysis | null;
	guide: GuideRecord | null;
	listenGuide?: ListenGuideRecord | null;
}

const FILE = () => path.join(PATHS.data, "analysis.json");

function parseAnalysis(raw: string): AnalysisFile {
	const parsed = JSON.parse(raw) as Partial<AnalysisFile>;
	return {
		analysis: parsed.analysis ?? null,
		guide: parsed.guide ?? null,
		listenGuide: parsed.listenGuide ?? null,
	};
}

function emptyAnalysis(): AnalysisFile {
	return { analysis: null, guide: null };
}

export const analysisStore = {
	readSnapshot(): { file: Readonly<AnalysisFile>; generation: number } {
		const result = readJsonCached<AnalysisFile>(FILE(), parseAnalysis, emptyAnalysis);
		return { file: result.value, generation: result.generation };
	},
	read(): AnalysisFile {
		return structuredClone(this.readSnapshot().file);
	},
	write(file: AnalysisFile): void {
		const normalized: AnalysisFile = {
			analysis: file.analysis ?? null,
			guide: file.guide ?? null,
			listenGuide: file.listenGuide ?? null,
		};
		writeJsonAtomicCached(FILE(), JSON.stringify(file, null, 2), structuredClone(normalized));
	},
	update(change: (latest: AnalysisFile) => AnalysisFile): AnalysisFile {
		const next = change(analysisStore.read());
		analysisStore.write(next);
		return next;
	},
};
