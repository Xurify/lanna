import * as fs from "node:fs";
import * as path from "node:path";
import { PATHS } from "../../config.ts";
import type { PastJob } from "../core/contracts.ts";

interface SavedJob {
	file: string;
	job: PastJob;
}

function savedJobsOf(chatId: string): SavedJob[] {
	const folder = path.join(PATHS.data, "jobs");
	if (!fs.existsSync(folder)) return [];
	return fs
		.readdirSync(folder)
		.filter((name) => name.endsWith(".json"))
		.flatMap((name) => {
			const file = path.join(folder, name);
			const job = readJob(file);
			return job?.chatId === chatId ? [{ file, job }] : [];
		});
}

function readJob(file: string): PastJob | null {
	try {
		return JSON.parse(fs.readFileSync(file, "utf-8")) as PastJob;
	} catch {
		return null;
	}
}

export function listPastJobs(chatId: string): PastJob[] {
	return savedJobsOf(chatId).map(({ job }) => job);
}

export function deletePastJobsForChat(chatId: string): void {
	for (const { file } of savedJobsOf(chatId)) fs.rmSync(file, { force: true });
}
