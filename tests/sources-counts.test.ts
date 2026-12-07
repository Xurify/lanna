import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FEATURES, sourcesOf } from "../src/core/sources.ts";
import { FEATURE_SOURCE_COUNTS } from "../components/sources/sources-note.tsx";

describe("SourcesNote lazy counts stay aligned with src/core/sources.ts", () => {
	it("matches every feature id and source count", () => {
		const expected = Object.fromEntries(FEATURES.map((feature) => [feature.id, sourcesOf(feature).length]));
		assert.deepEqual(FEATURE_SOURCE_COUNTS, expected);
	});
});
