import React from "react";
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { TaskGrid } from "../components/lesson/task-grid.tsx";
import type { LessonTask } from "../src/core/lesson.ts";
import { patchGlobals } from "./helpers/globals.ts";

const restoreGlobals = patchGlobals({ React });
after(() => restoreGlobals());

const GRID_TASK: Extract<LessonTask, { kind: "grid" }> = {
	kind: "grid",
	form: "napíšem",
	rows: ["Imperfective", "Perfective"],
	cols: ["Past", "Present", "Future"],
	target: { row: 1, col: 1 },
	cells: [
		{ row: 0, col: 0, form: "písal" },
		{ row: 0, col: 1, form: "píšem" },
		{ row: 0, col: 2, form: "budem písať" },
		{ row: 1, col: 0, form: "napísal" },
		{ row: 1, col: 1, form: "napíšem", note: "napíšem: present form = future meaning" },
		{ row: 1, col: 2, form: null, note: "perfective future: no such form" },
	],
};

describe("TaskGrid anti-spoiler reveal", () => {
	it("hides every form, note, and asked marker until revealed", () => {
		const html = renderToStaticMarkup(<TaskGrid task={GRID_TASK} revealed={false} />);
		assert.ok(html.includes('data-revealed="false"'));
		assert.equal((html.match(/empty cell/g) ?? []).length, 6);
		for (const cell of GRID_TASK.cells) {
			if (cell.form) assert.ok(!html.includes(cell.form), `${cell.form} stayed hidden`);
			if (cell.note) assert.ok(!html.includes(cell.note), `${cell.note} stayed hidden`);
		}
		assert.ok(!html.includes("data-asked"));
	});

	it("reveals all forms, marks the single asked cell, and places notes in the caption", () => {
		const html = renderToStaticMarkup(<TaskGrid task={GRID_TASK} revealed={true} />);
		assert.ok(html.includes('data-revealed="true"'));
		assert.ok(!html.includes("empty cell"));
		for (const cell of GRID_TASK.cells) {
			if (cell.form) assert.ok(html.includes(`>${cell.form}</span>`), `${cell.form} shown`);
		}
		const caption = html.match(/data-testid="task-grid-caption"[^>]*>([^<]*)</)?.[1] ?? "";
		for (const cell of GRID_TASK.cells) {
			if (cell.note) assert.ok(caption.includes(cell.note), `${cell.note} in caption`);
		}
		assert.equal((html.match(/data-asked="true"/g) ?? []).length, 1);
	});
});
