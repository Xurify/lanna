import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { Skills } from "@/components/plan/skills";
import { skillWeeks, type SkillWeek } from "@/src/core/skill-progress";
import { patchGlobals } from "./helpers/globals.ts";

let root: Root;
let restore: () => void;

beforeEach(() => {
	const { window } = parseHTML("<html><body><main></main></body></html>");
	restore = patchGlobals({
		React,
		window,
		document: window.document,
		Element: window.Element,
		HTMLElement: window.HTMLElement,
		IS_REACT_ACT_ENVIRONMENT: true,
	});
	root = createRoot(document.querySelector("main")!);
});

afterEach(async () => {
	await act(async () => root.unmount());
	restore();
});

const history = () =>
	skillWeeks(new Date("2026-12-12T12:00:00Z"), 0, {
		reviews: [],
		lessons: [],
		grammarUnits: new Set(),
		speech: [],
		stories: [],
	});
const show = (weeks: SkillWeek[]) => act(async () => root.render(<Skills weeks={weeks} language="Slovak" />));
const panel = () => document.querySelector<HTMLElement>("#skill-evidence")!;
const click = (button: HTMLElement) => act(async () => button.click());
const rows = () => document.querySelectorAll<HTMLButtonElement>('[aria-controls="skill-evidence"]');
const earlier = () => panel().querySelectorAll<HTMLButtonElement>("ol button");
const menu = () => document.querySelector<HTMLButtonElement>('[aria-haspopup="listbox"]')!;
const results = () =>
	Array.from(panel().querySelectorAll("tbody tr"), (row) =>
		Array.from(row.querySelectorAll("th, td"), (cell) => cell.textContent),
	);

test("choosing a bar and choosing a comparison period keep every skill on the same week", async () => {
	const weeks = history();
	weeks[4]!.scores.Vocabulary = { right: 56, total: 72 };
	weeks[0]!.scores.Vocabulary = { right: 5, total: 10 };
	weeks[3]!.scores.Vocabulary = { right: 31, total: 50 };
	weeks[3]!.scores.Grammar = { right: 4, total: 6 };
	await show(weeks);
	assert.equal(earlier().length, 4);
	assert.equal(earlier()[0]!.getAttribute("aria-pressed"), "true");
	assert.deepEqual(results(), [["Cards recalled", "56 of 72", "5 of 10"]]);
	assert.match(panel().textContent!, /78%/);
	await click(earlier()[3]!);
	assert.equal(menu().textContent, "1 week ago");
	assert.match(rows()[1]!.textContent!, /4 of 6/);
	assert.equal(earlier()[3]!.getAttribute("aria-pressed"), "true");
	assert.match(panel().textContent!, /Nov 29–Dec 5/);
	assert.deepEqual(results(), [["Cards recalled", "56 of 72", "31 of 50"]]);
	await click(menu());
	await click(document.querySelectorAll<HTMLButtonElement>('[role="option"] button')[3]!);
	assert.equal(earlier()[0]!.getAttribute("aria-pressed"), "true");
	assert.deepEqual(results(), [["Cards recalled", "56 of 72", "5 of 10"]]);
});

test("a zero score stays distinct from an empty week and a skill with only practice time", async () => {
	const weeks = history();
	weeks[4]!.scores.Listening = { right: 0, total: 10 };
	weeks[4]!.evidence.speakingMinutes = 3;
	await show(weeks);
	assert.equal(panel().querySelector("a")?.getAttribute("href"), "/listen");
	assert.deepEqual(results(), [["Exact on first play", "0 of 10", "—"]]);
	assert.match(panel().querySelector("ol li:last-child")!.textContent!, /0%/);
	assert.match(earlier()[0]!.getAttribute("aria-label")!, /no score/);
	await click(rows()[3]!);
	assert.equal(panel().querySelector("ol"), null);
	assert.deepEqual(results(), [
		["Clear lines", "Unscored", "—"],
		["Practice time", "3 min", "—"],
	]);
	assert.equal(panel().querySelector("a")?.getAttribute("href"), "/speak/self-talk");
});

test("a breakdown aligns each measure even if the two weeks have different kinds of practice", async () => {
	const weeks = history();
	const latest = weeks[4]!;
	const earlier = weeks[0]!;
	latest.scores.Listening = { right: 1, total: 4 };
	latest.evidence.listeningReplayed = { right: 0, total: 2 };
	earlier.scores.Listening = { right: 2, total: 5 };
	earlier.evidence.listeningAssisted = { right: 1, total: 3 };
	earlier.evidence.listeningMeaning = { right: 1, total: 2 };
	latest.scores.Reading = { right: 4, total: 5 };
	latest.evidence.firstReads = 1;
	earlier.evidence.withLookups = { right: 1, total: 3, reads: 2 };
	latest.evidence.rereads = { right: 0, total: 0, reads: 1 };
	await show(weeks);
	assert.deepEqual(results(), [
		["Exact on first play", "1 of 4", "2 of 5"],
		["Exact after replay", "0 of 2", "—"],
		["Exact with help", "—", "1 of 3"],
		["Meaning on first play", "—", "1 of 2"],
	]);
	await click(rows()[4]!);
	assert.deepEqual(results(), [
		["Without lookups", "4 of 5 1 read", "—"],
		["With lookups", "—", "1 of 3 2 reads"],
		["Rereads", "1 read", "—"],
	]);
});

test("a recent practice week stays selected across skills and the configured tutor opens its scene", async () => {
	const weeks: SkillWeek[] = history();
	const prior = weeks[2]!;
	prior.scores.Grammar = { right: 1, total: 3 };
	prior.evidence!.grammarAccents = 2;
	prior.scores.Speaking = { right: 0, total: 2 };
	weeks[4]!.tutorHref = "/speak/tutor?scene=cafe";
	await show(weeks);
	assert.equal(menu().textContent, "2 weeks ago");
	assert.deepEqual(results(), [
		["Correct forms", "—", "1 of 3"],
		["Accent-only misses", "—", "2"],
	]);
	await click(rows()[3]!);
	assert.deepEqual(results(), [["Clear lines", "—", "0 of 2"]]);
	assert.equal(earlier()[2]!.getAttribute("aria-pressed"), "true");
	assert.equal(panel().querySelector("a")?.getAttribute("href"), "/speak/tutor?scene=cafe");
});

test("empty history keeps every practice link without an empty score grid", async () => {
	await show(history());
	assert.equal(menu(), null);
	const links = ["/review", "/curriculum", "/listen", "/speak/self-talk", "/read"];
	assert.equal(rows().length, links.length);
	for (const [index, link] of links.entries()) {
		await click(rows()[index]!);
		assert.equal(panel().querySelector("a")?.getAttribute("href"), link);
		assert.equal(panel().querySelector("table, ol"), null);
	}
});
