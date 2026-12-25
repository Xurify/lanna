import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { noKeyRefusal, noModelRefusal, setupRefusal } from "../src/core/refusals.ts";
import { defaultThinkingLevel, parseSection, readUserSettings, readyToChat } from "../src/core/settings.ts";
import { thinkingLabel } from "../components/thinking-default.ts";

const strong = { model: { provider: "anthropic", id: "claude-opus-5-6" }, thinkingLevel: "high" as const };
const cheap = { model: { provider: "anthropic", id: "claude-haiku-4-5" } };

describe("reading the settings file", () => {
	it("keeps what it knows and drops the rest", () => {
		assert.deepEqual(
			readUserSettings({
				version: 1,
				general: { autoUpdate: false, colour: "red" },
				models: { strong, cheap, spare: cheap, vision: { thinkingLevel: "low" } },
				devices: { preferredPort: 1455 },
				compaction: { thresholdTokens: 9000 },
			}),
			{ version: 1, general: { autoUpdate: false }, models: { strong, cheap } },
		);
	});

	it("reads the places older versions wrote to", () => {
		const settings = readUserSettings({
			agent: {
				transcription: { engine: "whisper" },
				tools: { research: false, pdf: true },
				search: { engine: "brave" },
			},
			appearance: { proseFontSize: 18, fontFamily: "Georgia" },
		});
		assert.deepEqual(settings, {
			version: 1,
			transcription: { engine: "whisper" },
			tools: { research: false, pdf: true, searchEngine: "brave" },
			appearance: { readingSize: 18 },
		});
	});

	it("a file that is not an object is no settings at all", () => {
		for (const raw of [null, [], "text", 3]) assert.equal(readUserSettings(raw), null);
	});
});

describe("saving one section", () => {
	it("says what is wrong instead of dropping it", () => {
		const errorOf = (result: ReturnType<typeof parseSection>) => (result.ok ? null : result.error);
		assert.match(errorOf(parseSection("models", { fast: cheap }))!, /"fast" is not one of strong, cheap, vision/);
		assert.match(errorOf(parseSection("models", { strong: { thinkingLevel: "low" } }))!, /strong needs a model/);
		assert.match(errorOf(parseSection("models", { strong: { ...strong, thinkingLevel: "huge" } }))!, /thinking level/);
		assert.match(errorOf(parseSection("appearance", { readingSize: 40 }))!, /from 12 to 24/);
		assert.match(errorOf(parseSection("transcription", { engine: "ears" }))!, /whisper, elevenlabs/);
		assert.match(errorOf(parseSection("tools", { research: "yes" }))!, /research must be true or false/);
		assert.match(errorOf(parseSection("tools", { pdf: 1 }))!, /pdf must be true or false/);
		assert.match(errorOf(parseSection("tools", { searchEngine: "duckduckgo" }))!, /context, tavily, brave/);
		assert.match(errorOf(parseSection("general", "yes"))!, /JSON object/);
	});

	it("takes a port the desktop app can listen on", () => {
		assert.deepEqual(parseSection("devices", { preferredPort: 4100 }), { ok: true, settings: { preferredPort: 4100 } });
		assert.deepEqual(parseSection("devices", { preferredPort: null }), { ok: true, settings: {} });
		for (const preferredPort of [80, 0, 65536, 3010.5, "4000", Number.NaN, 1455])
			assert.equal(parseSection("devices", { preferredPort }).ok, false, String(preferredPort));
	});
});

describe("models", () => {
	it("the tutor needs Strong and Cheap, nothing more", () => {
		assert.equal(readyToChat({ strong, cheap }), true);
		assert.equal(readyToChat({ strong }), false);
		assert.equal(readyToChat(undefined), false);
	});

	it("a model without a chosen level thinks at medium, or as near as it can", () => {
		assert.equal(defaultThinkingLevel(["off", "low", "medium", "high"]), "medium");
		assert.equal(defaultThinkingLevel(["minimal", "low", "high"]), "low");
		assert.equal(defaultThinkingLevel(["off"]), "off");
		assert.equal(defaultThinkingLevel([]), "off");
	});

	it("levels are written out", () => {
		assert.deepEqual(["off", "xhigh", "max"].map(thinkingLabel), ["Off", "Extra high", "Max"]);
	});
});

describe("a refused turn", () => {
	it("tells the chat to open the setup", () => {
		assert.deepEqual(setupRefusal(JSON.stringify(noModelRefusal())), noModelRefusal());
		assert.match(setupRefusal(JSON.stringify(noKeyRefusal("openai")))!.error, /no OpenAI key/);
	});

	it("any other failure is not a setup problem", () => {
		for (const text of [undefined, "", "An error occurred.", "{broken", '{"error":"no"}'])
			assert.equal(setupRefusal(text), null);
	});
});
