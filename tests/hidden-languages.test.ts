import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { deviceLanguageQuery, setLanguageHidden, shownLanguages } from "../components/hidden-languages.ts";
import { patchGlobals } from "./helpers/globals.ts";

const store = new Map<string, string>();
const restoreGlobals = patchGlobals({
	localStorage: {
		getItem: (key: string) => store.get(key) ?? null,
		setItem: (key: string, value: string) => void store.set(key, value),
		removeItem: (key: string) => void store.delete(key),
	},
});
after(() => restoreGlobals());

const KEY = "lanna-hidden-languages";
const hiddenNow = (): string[] => JSON.parse(store.get(KEY) ?? "[]") as string[];
const profiles = [{ id: "slovak" }, { id: "russian" }, { id: "estonian" }];

beforeEach(() => store.clear());

test("a hidden language drops out of the menu", () => {
	assert.deepEqual(
		shownLanguages(profiles, "slovak", ["russian"]).map((p) => p.id),
		["slovak", "estonian"],
	);
});

test("the language being studied always shows, even when hidden", () => {
	assert.deepEqual(
		shownLanguages(profiles, "russian", ["russian", "estonian"]).map((p) => p.id),
		["slovak", "russian"],
	);
});

test("hiding twice keeps one entry, and showing removes it", () => {
	setLanguageHidden("russian", true);
	setLanguageHidden("russian", true);
	setLanguageHidden("estonian", true);
	assert.deepEqual(hiddenNow(), ["russian", "estonian"]);
	setLanguageHidden("russian", false);
	assert.deepEqual(hiddenNow(), ["estonian"]);
});

test("a damaged saved value hides nothing and is replaced on the next change", () => {
	store.set(KEY, "{not json");
	setLanguageHidden("estonian", true);
	assert.deepEqual(hiddenNow(), ["estonian"]);
	store.set(KEY, JSON.stringify(["russian", 3, null]));
	setLanguageHidden("slovak", true);
	assert.deepEqual(hiddenNow(), ["russian", "slovak"]);
});

test("alarm and reminder requests carry only this device’s hides, encoded separately", () => {
	setLanguageHidden("slovak", true);
	setLanguageHidden("example&count=99", true);
	const query = new URLSearchParams(deviceLanguageQuery({ tz: "90", count: "5" }).toString());
	assert.deepEqual(query.getAll("hidden"), ["slovak", "example&count=99"]);
	assert.deepEqual(query.getAll("count"), ["5"]);
	setLanguageHidden("slovak", false);
	assert.deepEqual(deviceLanguageQuery({}).getAll("hidden"), ["example&count=99"]);
});
