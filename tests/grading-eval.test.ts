import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-grading-eval-"));
process.env.LANNA_DATA_DIR = TMP_DATA;

const { runGradingEval } = await import("../scripts/eval-grading.ts");

after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

// The eval reads curriculum/slovak/lexicon.json and the language fixtures;
// thresholds are the ones docs/research/grading-accuracy.md commits to.
describe("grading and distractor eval", () => {
	const report = runGradingEval();
	const show = (rows: unknown[]) => JSON.stringify(rows.slice(0, 10), null, 1);

	it("grades at least 300 cases across Slovak, Russian and Estonian", () => {
		assert.ok(report.cases >= 300, `${report.cases} cases`);
		for (const lang of ["sk", "ru", "et"] as const) {
			const row = report.matrix[lang];
			const n = (["exact", "accents", "wrong"] as const).reduce(
				(sum, want) => sum + row[want].exact + row[want].accents + row[want].wrong,
				0,
			);
			assert.ok(n >= 70, `${lang}: ${n} cases`);
		}
	});

	it("marks fewer than 1% of right answers wrong", () => {
		assert.ok(report.falseNegatives / report.rightAnswers < 0.01, show(report.failures));
	});

	it("gives credit to fewer than 1% of mistakes", () => {
		assert.ok(report.falsePositives / report.mistakes < 0.01, show(report.failures));
	});

	it("names the cause of at least 95% of Listen misses", () => {
		assert.ok(report.causes.causeRight / report.causes.cases >= 0.95, show(report.causes.failures));
	});

	it("offers no duplicate, right or same-meaning wrong option", () => {
		assert.ok(report.distractorOptions > 1000, `${report.distractorOptions} options checked`);
		assert.equal(report.distractorFindings, 0, show(report.distractors.flatMap((d) => d.findings)));
	});

	it("lists the mark forms the lexicon has now", () => {
		assert.ok(report.markFormsInSync, "run bun scripts/eval-grading.ts --write-mark-forms");
	});
});
