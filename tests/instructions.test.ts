import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import { instructionFiles, tutorInstructions } from "../src/agent/instructions.ts";

const LONGEST_FILE = 16_000;
const LONGEST_INSTRUCTIONS = 60_000;

describe("the tutor's instructions", () => {
	it("hold every numbered file whole, the chat's own first, and nothing else", () => {
		const instructions = tutorInstructions();
		assert.ok(instructions.startsWith("# The chat"));
		for (const { name, file } of instructionFiles())
			assert.ok(instructions.includes(fs.readFileSync(file, "utf-8").trim()), name);
		for (const heading of ["## Grading an answer", "## Voice", "## Accuracy: non-negotiable"])
			assert.ok(instructions.includes(heading), heading);
		assert.ok(!instructions.includes("Prompt fragments"), "the folder's README is not for the model");
	});

	it("stay small enough to send with every message", () => {
		for (const { name, file } of instructionFiles())
			assert.ok(fs.readFileSync(file, "utf-8").length <= LONGEST_FILE, name);
		assert.ok(tutorInstructions().length <= LONGEST_INSTRUCTIONS);
	});
});
