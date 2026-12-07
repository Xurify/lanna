/**
 * GETTING UNSTUCK, END OF A TALK (2026-12-07): the server finds the moves in
 * the learner's own turns, keeps the help the screen reports, takes its price
 * off the talk's XP, and the next talk offers less of a move said unaided.
 * No model: the review is skipped with judge: false.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import type { LiveCallInput } from "../src/core/live.ts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-rescue-"));
process.env.LANNA_DATA_DIR = dir;
process.env.LANNA_PROFILE = "slovak";
const { liveXp } = await import("../src/core/live.ts");
const { rescueSupport } = await import("../src/core/rescue.ts");
const { SPEAK_SCENES } = await import("../src/core/speak.ts");
const { analyseTalk, speakingReports } = await import("../src/server/speaking-analysis.ts");
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const scene = SPEAK_SCENES[0]!;

function talk(learner: string[], rescue?: LiveCallInput["rescue"]): LiveCallInput {
	return {
		kind: "scene",
		ref: scene.id,
		title: scene.title,
		turns: learner.flatMap((text, i) => [
			{ role: "tutor" as const, text: "Dobrý deň, čo si dáte?", start: i * 8000, end: i * 8000 + 2000 },
			{ role: "learner" as const, text, start: i * 8000 + 3000, end: i * 8000 + 7000 },
		]),
		pausesMs: [],
		approximate: false,
		startedAt: "2026-12-07T10:00:00.000Z",
		endedAt: "2026-12-07T10:01:00.000Z",
		tools: [],
		...(rescue ? { rescue } : {}),
	};
}

test("a talk keeps the moves said and the help opened, and pays for the help", async () => {
	const input = talk(["Ako sa povie coffee?", "Je to niečo ako čaj, ale čierne."], {
		started: ["describe"],
		shown: [],
	});
	const outcome = await analyseTalk(input, { judge: false, now: new Date("2026-12-07T10:01:00Z") });
	assert.deepEqual(outcome.report.rescue, {
		said: ["ask-word", "describe"],
		started: ["describe"],
		shown: [],
		cost: 1,
	});
	assert.equal(outcome.xp, liveXp(outcome.report.metrics.talkSec, outcome.report.metrics.learnerTurns) - 1);
});

test("the next talk offers only the start of a move said unaided", () => {
	const support = rescueSupport(speakingReports().map((r) => r.rescue));
	assert.equal(support["ask-word"], "start");
	assert.equal(support.describe, "whole");
});
