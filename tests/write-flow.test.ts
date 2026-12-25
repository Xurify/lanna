import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-write-flow-"));
process.env.LANNA_DATA_DIR = data;
process.env.LANNA_PROFILE = "slovak";

const { PATHS } = await import("../config.ts");
const { checkWritten, finishWritten } = await import("../src/server/written-text.ts");
const { mistakesReport } = await import("../src/server/mistakes-snapshot.ts");
const { progressStore } = await import("../src/store/progress.ts");
const { reviewStore } = await import("../src/store/review.ts");
const { readWrittenTexts } = await import("../src/store/written-texts.ts");
const { HELP_COST, SLIP_XP, textXp } = await import("../src/core/writing-check.ts");
const { curriculumState, dailyPlan, nextLessonUnit } = await import("../src/core/curriculum.ts");
const checkRoute = await import("../app/api/write/route.ts");
const tryRoute = await import("../app/api/write/try/route.ts");
const finishRoute = await import("../app/api/write/finish/route.ts");

const NOW = new Date("2026-12-20T10:00:00Z");
const LATER = new Date("2026-12-21T10:00:00Z");
const TEXT = "Ráno idem do škola. Dakujem za knihu.";

beforeEach(() => {
	fs.rmSync(PATHS.writtenTexts, { force: true });
	const progress = progressStore.read();
	progressStore.write({ ...progress, xp: 0, days: {}, weak: {}, mixups: {} });
	reviewStore.writeCards({});
	mistakesReport(NOW);
});
after(() => fs.rmSync(data, { recursive: true, force: true }));

const idOf = (text: string, found: string) => checkWritten(text).slips.find((slip) => slip.found === found)!.id;
const post = (body: unknown) =>
	new Request("http://localhost/api/write", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body),
	});

test("a finished text pays for fixes less the help taken, and counts the day and its minutes", () => {
	const outcome = finishWritten(
		{
			text: TEXT,
			prompt: "normal-day",
			slips: [
				{ id: idOf(TEXT, "do škola"), help: 2, fix: "do školy" },
				{ id: idOf(TEXT, "Dakujem"), help: 0, fix: "Ďakujem" },
			],
			ms: 180_000,
			tz: 0,
		},
		NOW,
	);
	assert.equal(outcome.text.final, "Ráno idem do školy. Ďakujem za knihu.");
	assert.deepEqual([outcome.alone, outcome.helped, outcome.left], [1, 1, 0]);
	const expected = textXp(TEXT) + SLIP_XP + (SLIP_XP - HELP_COST.question - HELP_COST.rule);
	const progress = progressStore.read();
	assert.equal(progress.xp, expected);
	const day = progress.days["2026-12-20"]!;
	assert.equal(day.xp, expected);
	assert.equal(day.writings, 1);
	assert.equal(day.minutesBy?.writing, 3);
});

test("a fix the server does not accept is kept as left and earns nothing", () => {
	const outcome = finishWritten(
		{ text: TEXT, prompt: "free", slips: [{ id: idOf(TEXT, "do škola"), help: 0, fix: "do školu" }], ms: 0, tz: 0 },
		NOW,
	);
	assert.equal(outcome.left, 2);
	assert.equal(outcome.text.final, TEXT);
	assert.equal(progressStore.read().xp, textXp(TEXT));
});

test("saving the same text twice in a day pays once", () => {
	const input = { text: TEXT, prompt: "free", slips: [], ms: 60_000, tz: 0 };
	finishWritten(input, NOW);
	const xp = progressStore.read().xp;
	assert.equal(finishWritten(input, NOW).duplicate, true);
	assert.equal(progressStore.read().xp, xp);
	assert.equal(readWrittenTexts().length, 1);
});

test("slips reach Mistakes and Review, and the second slip on a unit makes it a weak spot", () => {
	const first = finishWritten({ text: TEXT, prompt: "free", slips: [], ms: 0, tz: 0 }, NOW);
	assert.ok(first.queued.length > 0);
	const cards = Object.values(reviewStore.readCards()).map((card) => card.slug);
	assert.deepEqual(
		first.queued.filter((slug) => !cards.includes(slug)),
		[],
	);
	const topic = mistakesReport(NOW).analysis!.writing!.topics.find((entry) => entry.unit === "gen")!;
	assert.equal(topic.lastFound, "do škola");
	assert.equal(progressStore.read().weak?.gen, undefined);

	finishWritten({ text: "Večer idem do banka.", prompt: "free", slips: [], ms: 0, tz: 0 }, LATER);
	assert.equal(progressStore.read().weak?.gen?.source, "writing");
	assert.equal(mistakesReport(LATER).analysis!.writing!.texts, 2);
});

test("a word Lanna does not know leaves no record when the learner keeps it", () => {
	const text = "Môj sused je kamarátt a býva v Bratislave.";
	const unsure = checkWritten(text).slips.filter((slip) => slip.kind === "unsure");
	assert.equal(unsure.length, 1);
	const outcome = finishWritten({ text, prompt: "free", slips: [{ id: unsure[0]!.id, help: 1 }], ms: 0, tz: 0 }, NOW);
	assert.deepEqual(outcome.text.slips, []);
	assert.deepEqual(outcome.queued, []);
});

test("the routes check, try and finish one text, and refuse what they cannot read", async () => {
	assert.equal((await checkRoute.POST(post({ text: 3 }))).status, 400);
	assert.equal((await checkRoute.POST(post({ text: "  " }))).status, 400);
	const found = await (await checkRoute.POST(post({ text: TEXT }))).json();
	const spot = found.slips.find((slip: { found: string }) => slip.found === "do škola");
	const attempt = async (fix: string) =>
		(await tryRoute.POST(post({ text: TEXT, slip: spot.id, fix }))).json() as Promise<{ fixed: boolean }>;
	assert.equal((await attempt("do školu")).fixed, false);
	assert.equal((await attempt("do školy")).fixed, true);
	assert.equal((await tryRoute.POST(post({ text: "Dobrý deň.", slip: spot.id, fix: "do školy" }))).status, 409);

	assert.equal((await finishRoute.POST(post({ text: TEXT, slips: [{ id: 4 }] }))).status, 400);
	const saved = await finishRoute.POST(
		post({ text: TEXT, prompt: "made-up", slips: [{ id: spot.id, help: 99, fix: "do školy" }], ms: 1e12, tz: 0 }),
	);
	assert.equal(saved.status, 200);
	const { text } = await saved.json();
	assert.equal(text.prompt, "free");
	assert.equal(text.slips[0].help, 3);
	assert.ok(text.ms <= 3_600_000);
});

test("Today turns to Write on the day after a spoken scene, and back to Speak after a text", () => {
	const evidence: Record<string, { lessons: number; reps: number; correct: number }> = {};
	for (const unit of curriculumState({}, "B2").chapters.flatMap((chapter) => chapter.units))
		if (unit.kind === "tutor") evidence[unit.id] = { lessons: 2, reps: 0, correct: 0 };
	const state = curriculumState(evidence, "B2");
	const today = { units: {}, reviews: 0, blitz: 0, talks: 0, stories: 0, tutors: 0 };
	const output = (prior: object[]) =>
		dailyPlan({
			state,
			evidence,
			review: { due: 0, newLeft: 0, available: true },
			minutesPerDay: 45,
			next: nextLessonUnit(state),
			dayOfYear: 10,
			day: today,
			priorDays: prior.map((extra) => ({ ...today, ...extra })) as never,
		})
			.tasks.map((task) => task.id as string)
			.filter((id) => id === "write" || id === "speak");
	assert.deepEqual(output([{ speaks: 1 }]), ["write"]);
	assert.deepEqual(output([{ speaks: 1 }, { writings: 1 }]), ["speak"]);
	assert.deepEqual(output([]), ["speak"]);
});
