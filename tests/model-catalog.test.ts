import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { clampThinkingLevel, getSupportedThinkingLevels } from "@earendil-works/pi-ai";
import { piEngineForSpec, piModels } from "../src/agent/models.ts";
import { BACKGROUND_MODEL_ROLES } from "../src/core/settings.ts";
import { resolveSettings, type EffectiveSlot } from "../src/core/settings-resolution.ts";
import {
	catalogDefaultsFor,
	catalogProviders,
	clampChatLevel,
	clampModelsLevels,
	modelCatalog,
	rolePinsFor,
	validateChatSettings,
	validateModelsSettings,
} from "../src/server/model-catalog.ts";
import { patchEnv } from "./helpers/globals.ts";

const restoreEnv = process.env.OPENROUTER_API_KEY
	? () => {}
	: patchEnv({ OPENROUTER_API_KEY: "test-key-openrouter-catalog" });
after(() => restoreEnv());

function glmModel() {
	const glm = piModels().getModel("openrouter", "z-ai/glm-5.3-flash");
	assert.ok(glm, "glm-5.3-flash in catalog");
	return glm!;
}

function qwenModel() {
	const qwen = piModels().getModel("openrouter", "qwen/qwen3.8-max-0902");
	assert.ok(qwen, "qwen3.8-max in catalog");
	return qwen!;
}

describe("model catalog federation and key detection", () => {
	it("checks dictation separately from model provider credentials", () => {
		const restore = patchEnv({ DEEPGRAM_API_KEY: undefined });
		try {
			assert.equal(modelCatalog().dictationReady, false);
			process.env.DEEPGRAM_API_KEY = "test-key-for-dictation";
			assert.equal(modelCatalog().dictationReady, true);
		} finally {
			restore();
		}
	});

	it("federates only keyed providers and lists keyless providers for discovery", () => {
		const { models, providers, slots } = modelCatalog();
		assert.ok(models.length > 300);
		assert.equal(providers.find((provider) => provider.id === "openrouter")?.keyPresent, true);
		assert.deepEqual(Object.keys(slots), ["strong", "cheap", "vision"]);
		const keyless = providers.filter((provider) => !provider.keyPresent).map((provider) => provider.id);
		assert.ok(keyless.length > 0);
		for (const id of keyless) {
			assert.ok(!models.some((model) => model.provider === id), `keyless ${id} must not federate`);
		}
	});

	it("reads env keys fresh per call in catalogProviders", () => {
		assert.equal(catalogProviders().find((provider) => provider.id === "zai")?.keyPresent, false);
		const restoreZai = patchEnv({ ZAI_API_KEY: "test-zai-key-1234567890" });
		try {
			assert.equal(catalogProviders().find((provider) => provider.id === "zai")?.keyPresent, true);
		} finally {
			restoreZai();
		}
	});

	it("resolves BYOK defaults and role pins without inventing factory defaults", () => {
		assert.equal(catalogDefaultsFor(null), null);
		assert.deepEqual(catalogDefaultsFor({ provider: "openrouter", id: "z-ai/glm-5.3-flash", thinkingLevel: "low" }), {
			model: { provider: "openrouter", id: "z-ai/glm-5.3-flash" },
			thinkingLevel: "low",
		});
		const emptyPins = rolePinsFor(resolveSettings(null).agent.models);
		for (const role of BACKGROUND_MODEL_ROLES) assert.equal(emptyPins[role], null, role);

		const overridden = rolePinsFor(
			resolveSettings({
				version: 1,
				models: { cheap: { model: { provider: "openrouter", id: "qwen/qwen3.8-flash" } } },
				agent: {
					models: {
						researcher: { model: { provider: "openrouter", id: "z-ai/glm-5.3-flash" }, thinkingLevel: "high" },
					},
				},
			}).agent.models,
		);
		assert.deepEqual(overridden.researcher, {
			model: { provider: "openrouter", id: "z-ai/glm-5.3-flash" },
			thinkingLevel: "high",
		});
	});
});

describe("settings validation and thinking-level clamping", () => {
	it("accepts valid or empty model/chat settings and rejects unknown providers or models", () => {
		assert.deepEqual(validateModelsSettings({}), { ok: true });
		assert.equal(
			validateModelsSettings({ strong: { model: { provider: "openrouter", id: "z-ai/glm-5.3-flash" } } }).ok,
			true,
		);
		assert.equal(validateModelsSettings({ cheap: { model: { provider: "nope", id: "x" } } }).ok, false);
		assert.equal(validateModelsSettings({ vision: { model: { provider: "openrouter", id: "nope/nope" } } }).ok, false);
		assert.deepEqual(
			validateModelsSettings({
				strong: { model: { provider: "openrouter", id: "z-ai/glm-5.3-flash" }, thinkingLevel: "minimal" },
			}),
			{ ok: true },
		);
		assert.deepEqual(validateChatSettings({}), { ok: true });
		assert.deepEqual(validateChatSettings({ thinkingLevel: "xhigh" }), { ok: true });
		assert.equal(validateChatSettings({ model: { provider: "nope", id: "x/y" } }).ok, false);
		assert.equal(validateChatSettings({ model: { provider: "openrouter", id: "nope/nope" } }).ok, false);
	});

	it("clamps slot and chat thinking levels to each model's supported range", () => {
		const glm = { model: { provider: "openrouter", id: "z-ai/glm-5.3-flash" }, thinkingLevel: "xhigh" as const };
		assert.equal(clampModelsLevels({ strong: glm }).strong?.thinkingLevel, "max");
		assert.equal(clampModelsLevels({ strong: { ...glm, thinkingLevel: "minimal" } }).strong?.thinkingLevel, "low");
		assert.equal(clampModelsLevels({ strong: { ...glm, thinkingLevel: "off" } }).strong?.thinkingLevel, "low");
		assert.equal(clampModelsLevels({ strong: { ...glm, thinkingLevel: "high" } }).strong?.thinkingLevel, "high");
		assert.deepEqual(clampModelsLevels({ strong: { model: glm.model } }), { strong: { model: glm.model } });

		const strong: EffectiveSlot = { provider: "openrouter", id: "z-ai/glm-5.3-flash" };
		assert.equal(
			clampChatLevel({ model: { provider: "openrouter", id: "qwen/qwen3.8-max-0902" }, thinkingLevel: "xhigh" }, strong)
				.thinkingLevel,
			clampThinkingLevel(qwenModel(), "xhigh"),
		);
		assert.equal(clampChatLevel({ thinkingLevel: "xhigh" }, strong).thinkingLevel, "max");
		assert.deepEqual(clampChatLevel({ thinkingLevel: "minimal" }, null), { thinkingLevel: "minimal" });
	});

	it("clamps explicit levels in piEngineForSpec, resolves unset defaults, and throws on unknown models", async () => {
		const glm = glmModel();
		assert.deepEqual(getSupportedThinkingLevels(glm), ["low", "high", "max"]);
		assert.equal(
			piEngineForSpec({ provider: "openrouter", id: "z-ai/glm-5.3-flash", thinkingLevel: "minimal" }).level,
			"low",
		);
		assert.equal(piEngineForSpec({ provider: "openrouter", id: "z-ai/glm-5.3-flash" }).level, "low");
		assert.throws(
			() => piEngineForSpec({ provider: "openrouter", id: "nope/nope", thinkingLevel: "low" }),
			/catalog has no model/,
		);
		const { piEngineFor } = await import("../src/agent/models.ts");
		assert.throws(() => piEngineFor("prober"), /no configured model for role "prober"/);
	});
});
