import assert from "node:assert/strict";
import { test } from "node:test";
import { nearestOpen, stageSentence } from "../src/core/stage.ts";
import type { MilestoneEstimate } from "../src/core/milestones.ts";

const noEta = { planned: null, pace: null, daysPlanned: null, daysPace: null };

function estimate(title: string, overrides: Partial<MilestoneEstimate> = {}): MilestoneEstimate {
	return {
		def: { id: title, title } as MilestoneEstimate["def"],
		status: "far",
		binding: "speed",
		words: { have: 900, need: 1800, toGo: 900, coverageNow: 0.8, coverageTarget: 0.95, eta: noEta },
		speed: { have: 40, need: 100, basis: "listen", hoursToGo: 50, hoursBasis: "trend", eta: noEta },
		eta: { planned: "2027-03-01", pace: "2027-04-01", daysPlanned: 100, daysPace: 130 },
		verdict: "",
		missing: [],
		...overrides,
	} as MilestoneEstimate;
}

test("stageSentence reflects binding constraint, estimated speed, and empty/reached states", () => {
	const speedBound = stageSentence([estimate("A casual vlog")]);
	assert.equal(speedBound.binding, "speed");
	assert.deepEqual(speedBound.words, { have: 900, need: 1800, estimated: false });
	assert.deepEqual(speedBound.speed, { have: 40, need: 100, estimated: false });

	const estimatedSpeed = stageSentence([
		estimate("A film", {
			speed: { have: 60, need: 150, basis: "level", hoursToGo: 30, hoursBasis: "ladder", eta: noEta },
		}),
	]);
	assert.equal(estimatedSpeed.speed?.estimated, true);

	const readOnly = stageSentence([
		estimate("The news", {
			binding: "words",
			speed: { have: 0, need: 0, basis: "level", hoursToGo: 0, hoursBasis: "ladder", eta: noEta },
		}),
	]);
	assert.equal(readOnly.binding, "words");
	assert.equal(readOnly.speed, null);
	assert.equal(stageSentence([]).binding, null);
	assert.equal(stageSentence([estimate("Done", { status: "reached" })]).title, null);
});

test("nearestOpen selects the unreached milestone with the soonest date", () => {
	const far = estimate("Far", { eta: { planned: null, pace: "2028-01-01", daysPlanned: null, daysPace: 400 } });
	const near = estimate("Near", { eta: { planned: null, pace: "2027-01-01", daysPlanned: null, daysPace: 60 } });
	const reached = estimate("Done", {
		status: "reached",
		eta: { planned: null, pace: null, daysPlanned: 0, daysPace: 0 },
	});
	assert.equal(nearestOpen([far, near, reached])?.def.title, "Near");
	assert.equal(stageSentence([far, near]).title, "Near");
});
