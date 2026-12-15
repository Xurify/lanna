import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveClimbView } from "@/lib/climb-view";

describe("resolveClimbView", () => {
	it("defaults to chapters, honors URL over saved choice, and migrates legacy path", () => {
		assert.equal(resolveClimbView(undefined, undefined), "chapters");
		assert.equal(resolveClimbView("mountain", "chapters"), "mountain");
		assert.equal(resolveClimbView(["chapters"], "mountain"), "chapters");
		assert.equal(resolveClimbView(undefined, "mountain"), "mountain");
		assert.equal(resolveClimbView("nonsense", "nonsense"), "chapters");
		assert.equal(resolveClimbView("path", undefined), "chapters");
		assert.equal(resolveClimbView(undefined, "path"), "chapters");
	});
});
