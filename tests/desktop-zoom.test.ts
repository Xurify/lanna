import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";

const { keyStep, nextZoom } = createRequire(import.meta.url)("../electron/zoom.cjs") as {
	keyStep: (input: { type: string; key: string; meta?: boolean; control?: boolean }) => string | null;
	nextZoom: (factor: number, step: string) => number;
};

describe("the desktop window's zoom", () => {
	it("walks the steps, stays inside them and starts from a factor read back slightly off", () => {
		assert.equal(nextZoom(1.0000001, "in"), 1.1);
		assert.equal(nextZoom(1.0999999, "out"), 1);
		assert.equal(nextZoom(2, "in"), 2);
		assert.equal(nextZoom(0.75, "out"), 0.75);
		assert.equal(nextZoom(1.5, "actual"), 1);
	});

	it("answers Control or Command with plus, equals, minus and zero, on the way down only", () => {
		const pressed = (key: string, held = {}) => keyStep({ type: "keyDown", key, control: true, ...held });
		assert.deepEqual(
			["=", "+", "-", "0", "a"].map((key) => pressed(key)),
			["in", "in", "out", "actual", null],
		);
		assert.equal(pressed("-", { control: false }), null);
		assert.equal(pressed("-", { type: "keyUp" }), null);
	});
});
