import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import {
	appendJsonlCached,
	clearAllFileCaches,
	readJsonCached,
	readJsonlCached,
	writeJsonAtomicCached,
} from "../src/store/file-cache.ts";

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-file-cache-"));
process.env.LANNA_DATA_DIR = scratch;
process.env.LANNA_PROFILE = "slovak";

const { reviewStore } = await import("../src/store/review.ts");

after(() => {
	clearAllFileCaches();
	fs.rmSync(scratch, { recursive: true, force: true });
});

describe("file-cache", () => {
	test("caches parsed JSON across reads and invalidates on external overwrite", () => {
		const file = path.join(scratch, "sample.json");
		let parseCount = 0;
		const parseObject = (raw: string) => {
			parseCount += 1;
			return JSON.parse(raw) as { count: number };
		};

		writeJsonAtomicCached(file, JSON.stringify({ count: 1 }), { count: 1 });
		const first = readJsonCached(file, parseObject, () => ({ count: 0 }));
		const second = readJsonCached(file, parseObject, () => ({ count: 0 }));
		assert.equal(first.value.count, 1);
		assert.equal(second.generation, first.generation);
		assert.equal(parseCount, 0);

		fs.writeFileSync(file, JSON.stringify({ count: 222 }), "utf-8");
		const afterExternal = readJsonCached(file, parseObject, () => ({ count: 0 }));
		assert.equal(afterExternal.value.count, 222);
		assert.notEqual(afterExternal.generation, first.generation);
		assert.equal(parseCount, 1);
	});

	test("reads appended JSONL incrementally and re-reads on external rewrite", () => {
		const file = path.join(scratch, "events.jsonl");
		const initialLine = `${JSON.stringify({ id: 1, text: "a".repeat(80) })}\n`;
		fs.writeFileSync(file, initialLine, "utf-8");

		const first = readJsonlCached<{ id: number; text: string }>(file);
		assert.equal(first.entries.length, 1);
		assert.equal(first.entries[0]?.id, 1);

		fs.appendFileSync(file, `${JSON.stringify({ id: 2, text: "second" })}\n`, "utf-8");
		const afterExternalAppend = readJsonlCached<{ id: number; text: string }>(file);
		assert.deepEqual(
			afterExternalAppend.entries.map((entry) => entry.id),
			[1, 2],
		);

		appendJsonlCached(file, { id: 3, text: "third" });
		const afterCachedAppend = readJsonlCached<{ id: number; text: string }>(file);
		assert.deepEqual(
			afterCachedAppend.entries.map((entry) => entry.id),
			[1, 2, 3],
		);

		const rewritten =
			[
				JSON.stringify({ id: 90, text: "z".repeat(90) }),
				JSON.stringify({ id: 91, text: "rewritten larger file" }),
				JSON.stringify({ id: 92, text: "extra line" }),
			].join("\n") + "\n";
		fs.writeFileSync(file, rewritten, "utf-8");

		const afterRewrite = readJsonlCached<{ id: number; text: string }>(file);
		assert.deepEqual(
			afterRewrite.entries.map((entry) => entry.id),
			[90, 91, 92],
		);
	});

	test("reviewStore.readLogSummarySnapshot matches full log scan and tracks appends", () => {
		clearAllFileCaches();
		reviewStore.appendLog({
			cardId: "card-1",
			rating: 3,
			given: "dom",
			verdict: "exact",
			elapsedDays: 1,
			reviewedAt: "2026-01-01T10:00:00.000Z",
		});
		reviewStore.appendLog({
			cardId: "card-2",
			rating: 1,
			given: "wrong",
			verdict: "wrong",
			elapsedDays: 2,
			reviewedAt: "2026-01-02T10:00:00.000Z",
			knownRemoved: { slug: "kniha", lemma: "kniha" },
		});

		clearAllFileCaches();
		const fastSnapshot = reviewStore.readLogSummarySnapshot(Date.parse("2026-01-01T00:00:00.000Z"));
		assert.deepEqual(fastSnapshot.knownRemovals.get("kniha"), {
			slug: "kniha",
			lemma: "kniha",
			at: "2026-01-02T10:00:00.000Z",
		});
		assert.equal(fastSnapshot.recentEntries.length, 2);

		reviewStore.appendLog({
			cardId: "card-3",
			rating: 1,
			given: "bad",
			verdict: "wrong",
			elapsedDays: 3,
			reviewedAt: "2026-01-03T10:00:00.000Z",
			knownRemoved: { slug: "voda", lemma: "voda" },
		});

		const updatedFast = reviewStore.readLogSummarySnapshot(Date.parse("2026-01-01T00:00:00.000Z"));
		const fullSnapshot = reviewStore.readLogSnapshot();
		assert.deepEqual([...updatedFast.knownRemovals.entries()], [...fullSnapshot.knownRemovals.entries()]);
		assert.equal(updatedFast.recentEntries.length, 3);
	});

	test("reviewStore.updateCard keeps cards, list, and bySlug snapshots consistent", () => {
		clearAllFileCaches();
		const cardA = {
			id: "sk:dom:0",
			slug: "dom",
			lemma: "dom",
			gloss: "house",
			category: "Nouns",
			sentence: "To je dom.",
			answer: "dom",
			translation: "That is a house.",
			at: 6,
			state: "new" as const,
			due: "2026-01-01T00:00:00.000Z",
			reps: 0,
			lapses: 0,
			createdAt: "2026-01-01T00:00:00.000Z",
		};
		const cardB = { ...cardA, id: "sk:dom:1", sentence: "Vidím dom." };
		reviewStore.writeCards({ [cardA.id]: cardA, [cardB.id]: cardB });

		const updatedA = { ...cardA, state: "review" as const, reps: 1, due: "2026-01-05T00:00:00.000Z" };
		const snapshot = reviewStore.updateCard(updatedA);

		assert.equal(snapshot.cards[cardA.id]?.reps, 1);
		assert.equal(snapshot.list.length, 2);
		assert.equal(snapshot.bySlug.get("dom")?.length, 2);
		assert.equal(snapshot.bySlug.get("dom")?.find((card) => card.id === cardA.id)?.reps, 1);

		clearAllFileCaches();
		const reloaded = reviewStore.readCardsSnapshot();
		assert.equal(reloaded.cards[cardA.id]?.reps, 1);
		assert.equal(reloaded.bySlug.get("dom")?.length, 2);
	});
});
