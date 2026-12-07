import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-lesson-ack-"));
process.env.LANNA_DATA_DIR = TMP_DATA;
process.env.LANNA_PROFILE = "slovak";

const { recordLesson } = await import("../src/server/lesson.ts");
const { progressStore } = await import("../src/store/progress.ts");

after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

const reps = () => [
	{ itemId: "dom#0", slug: "dom", kind: "type" as const, verdict: "exact" as const },
	{ itemId: "mesto#0", slug: "mesto", kind: "type" as const, verdict: "exact" as const },
	{ itemId: "skola#0", slug: "skola", kind: "choose" as const, verdict: "exact" as const },
	{ itemId: "praca#0", slug: "praca", kind: "type" as const, verdict: "exact" as const },
];

describe("lesson saves with an id", () => {
	it("a retry with the same id is answered, not counted again", () => {
		const first = recordLesson({ unit: "loc", mode: "lesson", reps: reps(), tz: -60, clientId: "lesson-0001-aaaa" });
		const before = progressStore.read();
		const second = recordLesson({ unit: "loc", mode: "lesson", reps: reps(), tz: -60, clientId: "lesson-0001-aaaa" });
		const afterSave = progressStore.read();
		assert.equal(second.duplicate, true);
		assert.equal(second.xp, first.xp);
		assert.deepEqual(second.queued, first.queued);
		assert.equal(afterSave.xp, before.xp);
		assert.equal(afterSave.units.loc?.lessons, before.units.loc?.lessons);
	});

	it("a different id is a different lesson, and an id-less save always records", () => {
		const beforeDifferent = progressStore.read().xp;
		const again = recordLesson({ unit: "loc", mode: "lesson", reps: reps(), tz: -60, clientId: "lesson-0002-bbbb" });
		assert.equal(again.duplicate, undefined);
		assert.ok(progressStore.read().xp > beforeDifferent);

		const beforeUnkeyed = progressStore.read().xp;
		const unkeyed = recordLesson({ unit: "loc", mode: "lesson", reps: reps(), tz: -60 });
		assert.equal(unkeyed.duplicate, undefined);
		assert.ok(progressStore.read().xp >= beforeUnkeyed + unkeyed.xp);
	});
});
