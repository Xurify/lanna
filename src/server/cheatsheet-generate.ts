import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import type { PiEngine } from "../agent/models.ts";
import { runSubagent } from "../agent/subagents/pi-run.ts";
import {
	draftFallbackTitle,
	draftSystemPrompt,
	draftUserPrompt,
	parseDraft,
	DRAFT_PROMPT_MAX,
	type CheatsheetDraft,
} from "../core/cheatsheet-draft.ts";
import { writeFileAtomic } from "../store/atomic-file.ts";
import { progressStore } from "../store/progress.ts";
import { activeLanguage } from "./active-language.ts";
import { aiMissing, aiStatus } from "./ai-status.ts";
import { storyEngine } from "./story-engine-sync.ts";

export interface GenerateInput {
	prompt: string;
	previous?: string;
	change?: string;
	fresh?: boolean;
	engine?: PiEngine;
}

const draftsDir = () => path.join(PATHS.cheatsheets, "drafts");

function draftKey(language: string, prompt: string, previous: string, change: string): string {
	return crypto
		.createHash("sha256")
		.update(JSON.stringify([language, prompt, previous, change]))
		.digest("hex")
		.slice(0, 24);
}

function readCachedDraft(key: string): CheatsheetDraft | null {
	try {
		return JSON.parse(fs.readFileSync(path.join(draftsDir(), `${key}.json`), "utf-8")) as CheatsheetDraft;
	} catch {
		return null;
	}
}

export async function generateCheatsheetDraft(input: GenerateInput): Promise<CheatsheetDraft> {
	const prompt = input.prompt.replace(/\s+/g, " ").trim().slice(0, DRAFT_PROMPT_MAX);
	if (!prompt) throw new Error("Say what the cheatsheet is for.");
	const previous = (input.previous ?? "").trim();
	const change = (input.change ?? "").replace(/\s+/g, " ").trim().slice(0, DRAFT_PROMPT_MAX);
	const language = activeLanguage();
	const key = draftKey(language.tag, prompt, previous, change);
	if (!input.fresh) {
		const cached = readCachedDraft(key);
		if (cached) return cached;
	}

	const engine = input.engine ?? storyEngine()?.engine;
	if (!engine) throw new Error(aiMissing(aiStatus("cheap")));
	const { text } = await runSubagent([], {
		role: "researcher",
		engine,
		systemPrompt: draftSystemPrompt({
			language: language.english,
			nonLatinScript: !/\p{Script=Latin}/u.test(language.endonym),
			level: progressStore.read().goal?.level ?? "A2",
		}),
		prompt: draftUserPrompt({
			prompt,
			...(previous ? { previous } : {}),
			...(change ? { change } : {}),
		}),
		maxTurns: 1,
	});
	const draft = parseDraft(text, draftFallbackTitle(prompt));
	writeFileAtomic(path.join(draftsDir(), `${key}.json`), JSON.stringify(draft, null, "\t"));
	return draft;
}
