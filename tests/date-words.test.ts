import assert from "node:assert/strict";
import { test } from "node:test";
import { dateWords } from "../src/core/date-words.ts";

test("a calendar day keeps its own date in every time zone", () => {
	assert.equal(dateWords("2026-12-25"), "Dec 25");
	assert.equal(dateWords("2026-12-25", "fullDay"), "Friday, December 25");
	assert.equal(dateWords("2026-12-25", "month"), "December 2026");
});

test("a time reads on a 24-hour clock, and a broken date reads as nothing", () => {
	assert.equal(dateWords(new Date(2026, 11, 25, 0, 5), "time"), "00:05");
	assert.equal(dateWords(new Date(2026, 11, 25, 18, 30), "dayAndTime"), "Dec 25, 18:30");
	assert.equal(dateWords("not a date"), "");
});
