import assert from "node:assert/strict";
import { test } from "node:test";
import { placeTip } from "../components/ui/tip-place.ts";

const viewport = { width: 390, height: 800 };
const tip = { width: 100, height: 30 };

test("a tip sits on its side of the button and flips when the screen ends", () => {
	const middle = { top: 400, left: 150, width: 40, height: 40 };
	assert.deepEqual(placeTip(middle, tip, viewport, "top", "center"), { top: 364, left: 120 });
	assert.deepEqual(placeTip(middle, tip, viewport, "right", "center"), { top: 405, left: 196 });
	assert.deepEqual(placeTip({ ...middle, top: 10 }, tip, viewport, "top", "center"), { top: 56, left: 120 });
});

test("a tip stays inside the screen at the edges", () => {
	const corner = { top: 400, left: 380, width: 10, height: 40 };
	assert.equal(placeTip(corner, tip, viewport, "top", "start").left, 278);
	assert.equal(placeTip({ ...corner, left: 0 }, tip, viewport, "bottom", "center").left, 12);
});
