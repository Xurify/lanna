import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sketchStages, sketchSummary } from "@/components/lesson/case-sketch";
import { arrowD, boxD, inkRandom, lineD, loopD, patchD, smoothD } from "@/components/lesson/ink-paths";

const numbers = (pathData: string) => (pathData.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);

describe("ink paths", () => {
	it("stays deterministic per seed and returns finite coordinates", () => {
		assert.equal(lineD([0, 0], [100, 0], 4), lineD([0, 0], [100, 0], 4));
		assert.notEqual(lineD([0, 0], [100, 0], 4), lineD([0, 0], [100, 0], 5));
		const first = inkRandom(9);
		const second = inkRandom(9);
		assert.deepEqual([first(), first(), first()], [second(), second(), second()]);

		const paths = [
			lineD([10, 10], [200, 90], 1),
			boxD(10, 10, 60, 40, 2),
			loopD(100, 60, 30, 20, 3),
			patchD(100, 60, 30, 20, 4),
			smoothD([
				[0, 0],
				[10, 20],
				[30, 10],
			]),
			smoothD(
				[
					[0, 0],
					[10, 20],
					[30, 10],
				],
				true,
			),
			arrowD([10, 10], [200, 90], 5, 8).shaft,
			arrowD([10, 10], [200, 90], 5, 8).head,
		];
		for (const pathData of paths) {
			assert.ok(pathData.startsWith("M"), pathData);
			assert.ok(numbers(pathData).every(Number.isFinite), pathData);
		}
	});

	it("keeps straight strokes near the target line and builds a two-stroke arrowhead", () => {
		const [x1, y1, , , x2, y2] = numbers(lineD([0, 50], [200, 50], 6));
		assert.ok(Math.abs(x1!) < 4 && Math.abs(x2! - 200) < 4);
		assert.ok(Math.abs(y1! - 50) < 2 && Math.abs(y2! - 50) < 2);
		const { shaft, head } = arrowD([0, 0], [100, 0], 7);
		assert.equal((shaft.match(/M/g) ?? []).length, 1);
		assert.equal((head.match(/Q/g) ?? []).length, 2);
	});
});

describe("case sketch paradigms", () => {
	const units = ["gen", "loc", "ins", "dat", "acc-people", "acc-fem"] as const;
	const WHO = ["masculine animate", "masculine inanimate", "feminine", "feminine, ends in a consonant", "neuter"];

	it("covers every gender in full-case walk-throughs and changes each word from its dictionary form", () => {
		for (const unit of ["gen", "loc", "ins", "dat"] as const) {
			const genders = new Set(sketchStages(unit).map((stage) => stage.gender));
			assert.deepEqual([...genders].sort(), ["feminine", "masculine", "neuter"], unit);
		}
		for (const unit of units) {
			for (const stage of sketchStages(unit)) {
				assert.ok(stage.ending.length > 0, stage.dictionary);
				assert.notEqual(stage.base + stage.ending, stage.dictionary, stage.dictionary);
				assert.ok(stage.meaning.length > 0 && stage.cue.length > 0 && stage.why.length > 0, stage.dictionary);
			}
		}
	});

	it("provides a complete five-row paradigm summary for every case sketch unit", () => {
		for (const unit of units) {
			const summary = sketchSummary(unit)!;
			assert.deepEqual(
				summary.rows.map((row) => row.who),
				WHO,
				unit,
			);
			for (const row of summary.rows) assert.ok(row.stem.length > 0 && row.from.length > 0, `${unit} ${row.who}`);
		}
	});
});
