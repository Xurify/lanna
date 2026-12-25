import assert from "node:assert/strict";
import { test } from "node:test";
import { allChapters, curriculumState, curriculumUnit, hoursDone, nextLessonUnit } from "../src/core/curriculum.ts";
import { allUnits } from "../src/core/lesson.ts";
import {
	BRIDGE_LANGS,
	bridgeLanguages,
	KNOWN_LANGUAGES,
	explanationLanguages,
	knownLanguages,
	learnerProfileText,
	measuredWeak,
	placementTiers,
	PURPOSES,
	purposeGoals,
	purposeScenes,
	suggestedLevel,
	tierForChapter,
	type PlacementOutcome,
} from "../src/core/onboarding.ts";
import { unitBridges, unitsBridgedIn } from "../src/core/unit-bridges.ts";
import { SPEAK_SCENES } from "../src/core/speak.ts";

const SLOVAK = { code: "sk", english: "Slovak" };

function placed(rightByTier: Record<string, number>, level: "A2" | "B1", startChapter: string): PlacementOutcome {
	const units: PlacementOutcome["units"] = {};
	for (const tier of placementTiers()) {
		if (!(tier.id in rightByTier)) continue;
		for (const [index, unit] of tier.units.entries()) {
			const correct = Math.max(0, Math.min(2, rightByTier[tier.id]! - index * 2));
			units[unit] = { lessons: 0, reps: 2, correct, placed: true };
		}
	}
	return { level, startChapter, units, tiers: [], from: 0, ceiling: false, testedOut: [], weak: [] };
}

test("purposes map onto real goals and scenes, and the target follows the most demanding one", () => {
	for (const p of PURPOSES) {
		for (const g of p.goals) assert.equal(curriculumUnit(g)?.kind, "goal", `${p.id}: ${g} is not a goal on the map`);
		for (const s of p.scenes)
			assert.ok(
				SPEAK_SCENES.some((x) => x.id === s),
				`${p.id}: no Speak scene ${s}`,
			);
	}
	assert.equal(suggestedLevel([]), "A2");
	assert.equal(suggestedLevel(["daily"]), "A2");
	assert.equal(suggestedLevel(["daily", "family"]), "B1");
	assert.equal(suggestedLevel(["family", "work"]), "B2");
	assert.equal(suggestedLevel(["exam"], "B2"), "B2");
	assert.equal(suggestedLevel(["other"]), "A2", "a goal in the learner's own words sets no level; the chips do");
	assert.equal(suggestedLevel(["other", "work"]), "B2");
	assert.ok(purposeGoals(["family"]).has("can-family"));
	assert.deepEqual(purposeScenes(["daily", "family"]), ["cafe", "way", "shop", "doctor", "family", "colleague"]);
});

test("every placement tier references real lesson units and chapters; B2 chapters re-check from the last tier", () => {
	for (const tier of placementTiers()) {
		for (const unit of tier.units) {
			assert.ok(
				allUnits().some((candidate) => candidate.id === unit),
				`${tier.id}: ${unit} is not a lesson unit`,
			);
		}
		for (const chapter of tier.chapters)
			assert.ok(
				allChapters().some((candidate) => candidate.id === chapter),
				`${tier.id}: no chapter ${chapter}`,
			);
	}
	assert.equal(tierForChapter("hello"), 0);
	assert.equal(tierForChapter("shopping"), 2);
	assert.equal(tierForChapter("nuance"), 3);
	assert.equal(tierForChapter(undefined), 0);
});

test("placement moves the map: tested-out units are done, chapters behind the start are skipped and credited, Continue starts in the new chapter", () => {
	const o = placed({ a1a: 8, a1b: 8, a2: 5 }, "A2", "health");
	const s = curriculumState(o.units, "B2", { startChapter: o.startChapter });
	assert.equal(s.current, "health");
	assert.equal(s.level, "A2");
	for (const ch of s.chapters.slice(0, 6)) {
		assert.ok(ch.open, `${ch.id} is open`);
		assert.ok(ch.done, `${ch.id} counts as done`);
		for (const u of ch.units) assert.ok(u.status === "done" || u.status === "skipped", `${u.id}: ${u.status}`);
	}
	assert.equal(s.chapters.find((c) => c.id === "hello")!.units.find((u) => u.id === "present")!.status, "done");
	assert.equal(s.chapters.find((c) => c.id === "hello")!.units.find((u) => u.id === "lx-greetings")!.status, "skipped");
	assert.ok(s.chapters.find((c) => c.id === "health")!.open);
	assert.ok(!s.chapters.find((c) => c.id === "plans")!.open, "chapters after the start still unlock in order");
	assert.ok(
		hoursDone(s) >= 90 && hoursDone(s) <= 110,
		`A1 is credited, plus the A2 units tested out: ${hoursDone(s)} h`,
	);
	const next = nextLessonUnit(s);
	assert.ok(
		s.chapters.find((c) => c.id === "health")!.units.some((u) => u.id === next),
		`Continue is in the start chapter, got ${next}`,
	);
	// Without a start chapter the same evidence opens nothing beyond the ledger.
	const plain = curriculumState(o.units, "B2");
	assert.equal(plain.current, "hello");
	assert.equal(plain.chapters[0]!.units.find((u) => u.id === "lx-greetings")!.status, "open");
});

test("the profile block says what the tutor must not ask, and is null on a fresh profile", () => {
	assert.equal(learnerProfileText(SLOVAK, undefined, null, {}), null);
	const o = placed({ a1a: 8, a1b: 6 }, "A2", "health");
	const goal = {
		level: "B1" as const,
		minutesPerDay: 20,
		daysPerWeek: 5,
		purposes: ["family" as const, "daily" as const],
		languages: ["et" as const, "ru" as const],
		languageLevels: { et: "native" as const, ru: "A2" as const },
		otherLanguages: ["Swahili"],
		prior: "sentences" as const,
		onboardedAt: "2026-10-28T00:00:00Z",
		placedAt: "2026-10-28T00:10:00Z",
		placedLevel: o.level,
		startChapter: o.startChapter,
	};
	const state = curriculumState(o.units, goal.level, { startChapter: goal.startChapter });
	const text = learnerProfileText(SLOVAK, goal, state, o.units)!;
	assert.ok(text.startsWith("# This learner"));
	assert.ok(text.includes("family and friends; daily life"), text);
	assert.ok(text.includes("Target: B1"));
	assert.ok(text.includes("Knows: Estonian (native), Russian (A2 on the CEFR), Swahili."), text);
	assert.ok(text.includes("Russian: Six cases, three genders and aspect"), text);
	assert.ok(text.includes("Explanations in English."));
	assert.ok(!text.includes("Do not lean on Estonian"));
	// A learner without Estonian who wants German explanations.
	const own = learnerProfileText(
		SLOVAK,
		{ ...goal, purposes: ["other", "daily"], purposeNote: "a nursing job in Košice" },
		state,
		o.units,
	)!;
	assert.ok(own.includes('Slovak is for: daily life; in the learner\'s own words, "a nursing job in Košice".'), own);
	assert.ok(own.includes("Shape examples and scenes around those words"), own);
	const de = learnerProfileText(SLOVAK, { ...goal, languages: ["de", "en"], explainIn: ["de"] }, state, o.units)!;
	assert.ok(de.includes("Knows: German (B2 on the CEFR), English"), de);
	assert.ok(!de.includes("Estonian"), "no Estonian for a learner who does not know it");
	assert.ok(de.includes("Explain in German"), de);
	const two = learnerProfileText(SLOVAK, { ...goal, explainIn: ["en", "ru"] }, state, o.units)!;
	assert.ok(two.includes("Explanations in English. Also Russian, which the learner is still learning"), two);
	assert.ok(two.includes("key line and the grammar terms in Russian"), two);
	assert.ok(two.includes("knows Russian only at A2: keep those lines short"), two);
	assert.ok(text.includes("started with simple sentences"));
	assert.ok(text.includes("Placement check on 2026-10-28: works at A2; tested out of"));
	assert.ok(text.includes("missed"));
	assert.ok(text.includes('chapter "Health and body"'));
	assert.ok(text.includes("do not ask for either"));
});

test("measuredWeak: first tries once there are six, lesson answers labeled as the fallback, else nothing", () => {
	const unit = { title: "Genitive", reps: 20, accuracy: 0.9 };
	const m = measuredWeak(unit, { reps: 6, right: 2, accents: 1, slips: { base: 3, "same-word": 1 } })!;
	assert.equal(m.accuracy, 1 / 6);
	assert.equal(
		m.text,
		"Genitive 17% on first tries (1 of 6 right, 1 missed only accents; wrong: dictionary form, no ending (3) · wrong ending (1))",
	);
	assert.deepEqual(
		measuredWeak(unit, { reps: 3, right: 3, accents: 0, slips: {} }),
		{ accuracy: 0.9, text: "Genitive 90% on lesson answers" },
		"fewer than six first tries: the fallback, said as such",
	);
	assert.deepEqual(measuredWeak(unit, undefined), { accuracy: 0.9, text: "Genitive 90% on lesson answers" });
	assert.equal(measuredWeak({ title: "Genitive", reps: 5, accuracy: 0.4 }, undefined), null);
	assert.equal(measuredWeak({ title: "Genitive", reps: 20, accuracy: null }, undefined), null);
});

test("the tutor's weak points read the first tries, with lesson answers labeled as the fallback", () => {
	// gen: the lesson answers look fine (23/24), the first tries do not (3/8);
	// the first tries govern. dat: no first tries yet, the lesson answers speak.
	const evidence = {
		gen: { lessons: 2, reps: 24, correct: 23 },
		dat: { lessons: 2, reps: 10, correct: 6 },
		present: { lessons: 1, reps: 3, correct: 1 },
	};
	const state = curriculumState(evidence, "B2");
	const goal = {
		level: "B2" as const,
		minutesPerDay: 20,
		daysPerWeek: 5,
		languages: ["en" as const],
		onboardedAt: "2026-10-31T00:00:00Z",
	};
	const text = learnerProfileText(SLOVAK, goal, state, evidence, undefined, undefined, {
		gen: { reps: 8, right: 3, accents: 0, slips: { base: 5 } },
	})!;
	const line = text.split("\n").find((l) => l.includes("Measured weak points"))!;
	assert.match(line, /38% on first tries \(3 of 8 right; wrong: dictionary form, no ending \(5\)\)/, line);
	assert.match(line, /60% on lesson answers/, line);
	assert.ok(line.indexOf("38%") < line.indexOf("60%"), "the weakest first");
	assert.ok(!line.includes("Present"), "three reps is no measure");
});

test("the server round trip: the wizard's PUT and the drill's POST land in progress.json and the summary", async () => {
	const { setGoal, recordPlacement, progressSummary } = await import("../src/server/lesson.ts");
	const { progressStore } = await import("../src/store/progress.ts");
	progressStore.write({ ...progressStore.read(), units: {}, goal: undefined });
	let s = progressSummary(0);
	assert.equal(s.goal.onboardedAt, undefined);
	s = setGoal(
		{
			level: "B1",
			minutesPerDay: 20,
			daysPerWeek: 5,
			purposes: ["family", "bogus" as never, "family"],
			languages: ["et", "ru", "xx" as never, "ru"],
			languageLevels: { et: "native", ru: "basic" as never, de: "C1", en: "nope" as never },
			otherLanguages: [" Swahili ", "", "Swahili"],
			explainIn: ["ru", "et", "fi", "ru"],
			prior: "words",
			onboarded: true,
		},
		0,
		new Date("2026-10-28T10:00:00Z"),
	);
	assert.equal(s.goal.level, "B1");
	assert.deepEqual(s.goal.purposes, ["family"]);
	assert.equal(s.goal.daysPerWeek, 5);
	assert.deepEqual(s.goal.languages, ["et", "ru"]);
	assert.deepEqual(
		s.goal.languageLevels,
		{ et: "native", ru: "A2" },
		"levels only for known languages; a legacy level is read as CEFR",
	);
	s = setGoal({ purposes: ["other"], purposeNote: "  for my in-laws in Žilina  " }, 0);
	assert.equal(s.goal.purposeNote, "for my in-laws in Žilina");
	s = setGoal({ purposeNote: "   " }, 0);
	assert.equal(s.goal.purposeNote, undefined, "an empty note is dropped");
	assert.deepEqual(s.goal.otherLanguages, ["Swahili"]);
	assert.deepEqual(s.goal.explainIn, ["ru", "et"], "two at most, known ones only, in order");
	assert.ok(s.goal.onboardedAt);
	// Dropping Russian from the list drops it as the explanation language too; English is never stored.
	s = setGoal({ languages: ["et"], explainIn: ["ru"] }, 0);
	assert.equal(s.goal.explainIn, undefined);
	assert.deepEqual(s.goal.languageLevels, { et: "native" }, "Russian's level left with it");
	s = setGoal({ languageLevels: { et: "B2" } }, 0);
	assert.deepEqual(
		s.goal.languageLevels,
		{ et: "B2" },
		"a pressed level is stored, B2 too: the picker shows what is saved",
	);
	s = setGoal({ languages: ["et", "sv"] }, 0);
	assert.deepEqual(s.goal.languageLevels, { et: "B2" }, "a language added with no level stays unset");
	s = setGoal({ languages: ["et"], explainIn: ["en"] }, 0);
	assert.equal(s.goal.explainIn, undefined, "English alone is the default, not stored");
	s = setGoal({ languages: ["et", "ru"], explainIn: ["ru"] }, 0);
	const { lessonFor } = await import("../src/server/lesson.ts");
	assert.deepEqual(lessonFor("loc", 1).bridges, ["et", "ru"], "the lesson plan carries the bridge languages");
	s = setGoal({ languages: ["et", "ru"], languageLevels: { et: "A1", ru: "C2" } }, 0);
	assert.deepEqual(lessonFor("loc", 1).bridges, ["ru", "et"], "the better-known language leads");
	// The check's record: the outcome lands in progress.json; a re-check
	// from tier 2 replaces only the evidence of the tiers it asked again.
	const first = placed({ a1a: 8, a1b: 6 }, "A2", "health");
	const placementNow = new Date("2026-10-28T10:05:00Z");
	const r = recordPlacement({ outcome: first, reps: [], ms: 90_000, tz: 0 }, placementNow);
	assert.equal(r.level, "A2");
	assert.equal(r.startChapter, "health");
	assert.equal(r.summary.goal.placedLevel, "A2");
	assert.equal(r.summary.curriculum.current, "health");
	assert.ok(r.summary.projection.hoursDone >= 85);
	const rec = progressStore.read();
	assert.ok(rec.units["present"]?.placed);
	assert.equal(rec.units["present"]?.lessons, 0);
	assert.equal(rec.xp, progressStore.read().xp, "no XP for a measurement");
	assert.ok(r.summary.plan.tasks.some((t) => t.id === "speak"));
	const again = recordPlacement(
		{
			outcome: placed({ a2: 8 }, "B1", "stories"),
			reps: [],
			tz: 0,
			note: "Holds the A2 forms; aspect is the edge.",
			vocabulary: { size: 1850, at: "2026-10-29T10:05:00Z", reliable: true },
		},
		new Date("2026-10-29T10:05:00Z"),
	);
	assert.equal(again.startChapter, "stories");
	assert.ok(
		progressStore.read().units["present"]?.placed,
		"the first tiers' evidence stays: they were not asked again",
	);
	assert.equal(progressStore.read().goal?.placedNote, "Holds the A2 forms; aspect is the edge.");
	assert.equal(progressStore.read().goal?.vocabulary?.size, 1850);
	const text = learnerProfileText(SLOVAK, progressStore.read().goal, null, progressStore.read().units)!;
	assert.match(text, /Vocabulary check on 2026-10-29: about 1,850 lemmas/);
	assert.match(text, /aspect is the edge/);
	// Today's ETA uses the learner's days a week like the setup's does (it hard-coded six).
	const three = setGoal({ daysPerWeek: 3 }, 0).projection.etaPlanned!;
	const six = setGoal({ daysPerWeek: 6 }, 0).projection.etaPlanned!;
	assert.ok(three > six, `${three} should be later than ${six}`);
});

test("every grammar unit has a bridge in each of the four languages, and the profile picks them", () => {
	const grammar = allUnits()
		.filter((u) => u.kind !== "words" && u.kind !== "pairs" && !u.union)
		.map((u) => u.id);
	for (const lang of BRIDGE_LANGS) {
		const have = unitsBridgedIn(lang);
		for (const u of grammar) assert.ok(have.includes(u), `${u} lacks a ${lang} line`);
	}
	assert.deepEqual(
		unitBridges("gen", ["ru", "et", "ru"]).map((b) => b.lang),
		["ru", "et"],
		"the learner's order, once each",
	);
	assert.ok(unitBridges("gen", ["de"])[0]!.text.includes("ohne Zucker"));
	assert.deepEqual(unitBridges("lx-greetings" as never, ["et"]), [], "a words unit has no bridge");
	// Reading a profile: the new list, the setup's old shape, and none at all.
	assert.deepEqual(knownLanguages({ languages: ["de", "en"] }), ["de", "en"]);
	assert.deepEqual(knownLanguages({ firstLanguage: "et", bridges: ["ru", "cs"] }), ["et", "ru", "cs", "en"]);
	assert.deepEqual(knownLanguages({ firstLanguage: "other" }), ["en"]);
	assert.deepEqual(knownLanguages(undefined), ["et", "en"]);
	assert.deepEqual(bridgeLanguages({ languages: ["en", "ru", "fi", "pl"] }), ["ru", "fi"]);
	assert.deepEqual(
		bridgeLanguages({ languages: ["ru", "fi", "et"], languageLevels: { ru: "A2", et: "native" } }),
		["et", "fi", "ru"],
		"native, then the default B2, then A2",
	);
	assert.deepEqual(
		bridgeLanguages({ languages: ["ru", "et"], languageLevels: { ru: "fluent" as never, et: "good" as never } }),
		["ru", "et"],
		"legacy levels still order the bridges",
	);
	assert.ok(
		KNOWN_LANGUAGES.filter((l) => l.primary).length === 21 && KNOWN_LANGUAGES.length >= 60,
		"twenty-one chips (the one being learned is left out), the rest in the panel",
	);
	assert.equal(new Set(KNOWN_LANGUAGES.map((l) => l.id)).size, KNOWN_LANGUAGES.length, "no duplicate ids");
	assert.deepEqual(bridgeLanguages({ languages: [] }), []);
	assert.deepEqual(explanationLanguages({ explainIn: "et" }), ["et"], "the older single string still reads");
	assert.deepEqual(explanationLanguages({ explainIn: ["et", "ru", "de"] }), ["et", "ru"]);
	assert.deepEqual(explanationLanguages({}), ["en"]);
});

test("each target level says what it buys and which purposes it covers", async () => {
	const { LEVEL_CAN_DO, levelFit, levelFitLine, CEFR_ORDER } = await import("../src/core/index.ts");
	for (const lv of CEFR_ORDER) assert.ok(LEVEL_CAN_DO[lv].length > 40, `${lv} has a can-do line`);
	assert.equal(new Set(Object.values(LEVEL_CAN_DO)).size, CEFR_ORDER.length, "every level reads differently");
	const fit = levelFit("B1", ["family", "daily", "media", "other"]);
	assert.deepEqual(fit.covered, ["family", "daily"]);
	assert.deepEqual(fit.short, [{ purpose: "media", level: "B2" }]);
	assert.equal(
		levelFitLine("B1", ["family", "daily", "media"]),
		"Enough for family and friends, daily life. News, books and film needs B2: at B1 that part stays out of reach.",
	);
	assert.equal(levelFitLine("C1", ["exam"], "B2"), "Enough for an exam or citizenship.");
	assert.equal(
		levelFitLine("A1", ["exam"], "B2"),
		"An exam or citizenship needs B2: at A1 that part stays out of reach.",
	);
	assert.equal(levelFitLine("B2", ["other"]), "");
});

test("parallels name only the learner's languages and can be turned off", async () => {
	const { parallelsLine, parallelsOn, learnerProfileText, bridgeLanguages } = await import("../src/core/index.ts");
	assert.equal(
		parallelsLine({ languages: ["et", "cs", "en"] }, SLOVAK).startsWith(
			"When a Slovak rule mirrors one in Estonian, the Why? panel",
		),
		true,
		parallelsLine({ languages: ["et", "cs", "en"] }, SLOVAK),
	);
	assert.ok(
		parallelsLine({ languages: ["ru", "et"], languageLevels: { ru: "native", et: "A2" } }, SLOVAK).includes(
			"in Russian and Estonian,",
		),
		"best-known first, only languages with lines",
	);
	assert.ok(parallelsLine({ languages: ["en", "fr"] }, SLOVAK).startsWith("Explanations stay in English"));
	assert.equal(parallelsOn({}), true);
	assert.equal(parallelsOn({ showParallels: false }), false);
	assert.deepEqual(bridgeLanguages({ languages: ["et"] }), ["et"]);
	const off = learnerProfileText(
		SLOVAK,
		{
			level: "B2",
			minutesPerDay: 30,
			languages: ["et", "ru"],
			showParallels: false,
			onboardedAt: "2026-11-05T00:00:00Z",
		},
		null,
		{},
	)!;
	assert.ok(off.includes("turned parallels off"), off);
});

test("xpForPlan turns a plan's minutes into the XP those minutes earn at the learner's own rate", async () => {
	const { xpForPlan } = await import("../src/core/onboarding.ts");
	assert.equal(xpForPlan(90, 198), 300, "90 min at 198 XP an hour, to the nearest 10");
	assert.equal(xpForPlan(30, 198), 100);
	assert.equal(xpForPlan(5, 40), 10, "never under the 10 XP floor");
	assert.equal(xpForPlan(600, 400), 500, "never over the 500 XP cap");
	assert.equal(xpForPlan(90, null), 180, "no rate measured yet: a typical 120 XP an hour");
});

test("setup and the tutor's profile follow the language being learned, not Slovak", async () => {
	const { parallelsLine, learnerProfileText, priorsFor } = await import("../src/core/index.ts");
	const ESTONIAN = { code: "et", english: "Estonian" };
	// The lessons' parallels exist only for the lessons' own language.
	assert.ok(parallelsLine({ languages: ["sk", "ru", "en"] }, ESTONIAN).startsWith("Explanations stay in English"));
	assert.equal(priorsFor("Estonian").find((p) => p.id === "reading")?.title, "I read some Estonian");
	const goal = {
		level: "A2",
		minutesPerDay: 20,
		purposes: ["daily"],
		languages: ["et", "sk", "en"],
		onboardedAt: "2026-11-05T00:00:00Z",
	} as Parameters<typeof learnerProfileText>[1];
	const text = learnerProfileText(ESTONIAN, goal, null, {})!;
	assert.match(text, /^- Estonian is for:/m);
	assert.match(text, /Knows: Slovak/, "Slovak is a language the learner knows");
	assert.doesNotMatch(text, /Knows:[^\n]*Estonian \(/, "the target is not listed as a known language");
	assert.doesNotMatch(text, /Slovak is for|Slovak examples/);
});
