import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatElapsed, toBlobs, type ActivityFeed, type FeedTask } from "../components/activity-dock.tsx";
import { formatTokens, formatUsd } from "../components/usage-format.ts";

const NOW = Date.parse("2026-09-09T12:00:00Z");

const feedOf = (tasks: FeedTask[]): ActivityFeed => ({ tasks });

const task = (overrides: Partial<FeedTask> = {}): FeedTask => ({
	id: "video:aaaaaaaaaaa",
	kind: "video",
	title: "Bratislava za jeden deň",
	step: "Translating",
	status: "running",
	startedAt: NOW - 20_000,
	...overrides,
});

describe("activity dock pure layer", () => {
	it("formats elapsed durations, dollar costs, and compact token counts", () => {
		assert.equal(formatElapsed(45_000), "45s");
		assert.equal(formatElapsed(184_000), "3m 04s");
		assert.equal(formatElapsed(4_320_000), "1h 12m");
		assert.equal(formatUsd(0.0014), "$0.0014");
		assert.equal(formatUsd(1.5), "$1.50");
		assert.equal(formatTokens(38_000), "38k");
		assert.equal(formatTokens(1_234_567), "1.2M");
		assert.equal(formatTokens(950), "950");
	});

	it("orders only running tasks oldest first and omits finished tasks", () => {
		const blobs = toBlobs(
			feedOf([
				task({ id: "video:ccccccccccc", startedAt: NOW - 5_000 }),
				task(),
				task({ id: "video:bbbbbbbbbbb", status: "done" }),
			]),
		);
		assert.deepEqual(
			blobs.map((blob) => blob.id),
			["video:aaaaaaaaaaa", "video:ccccccccccc"],
		);
		assert.equal(blobs[0]!.activity, "Translating");
	});
});
