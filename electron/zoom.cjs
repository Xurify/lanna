"use strict";

const STEPS = [0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
// Chromium stores the zoom as a logarithm, so a factor reads back slightly off.
const SAME = 0.001;

function nextZoom(factor, step) {
	if (step === "in") return STEPS.find((candidate) => candidate > factor + SAME) ?? STEPS.at(-1);
	if (step === "out") return STEPS.findLast((candidate) => candidate < factor - SAME) ?? STEPS[0];
	return 1;
}

function keyStep({ type, key, meta, control }) {
	if (type !== "keyDown" || !(meta || control)) return null;
	return { "=": "in", "+": "in", "-": "out", 0: "actual" }[key] ?? null;
}

module.exports = { keyStep, nextZoom };
