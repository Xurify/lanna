import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { strongKeyless } from "../components/setup-cta.tsx";
import { stillOffered } from "../components/setup-dialog.tsx";
import { piEngineForSpec, piModels, upgradeThinkingLevel, withThinkingLevel } from "../src/agent/models.ts";
import { pictureEngine, slotEngine } from "../src/server/engines.ts";
import { modelCatalog } from "../src/server/model-catalog.ts";
import { saveSection } from "../src/server/settings-sections.ts";
import { patchEnv } from "./helpers/globals.ts";

const restore = patchEnv({ OPENROUTER_API_KEY: "openrouter-throwaway-key", ZAI_API_KEY: undefined });
after(restore);

const openRouter = piModels().getModels("openrouter");
const seeing = openRouter.find(({ input }) => input.includes("image"))!;
const blind = openRouter.find(({ input }) => !input.includes("image"))!;
const choose = ({ provider, id }: typeof seeing) => ({ model: { provider, id } });

describe("the model catalog", () => {
	it("lists the models of the providers that have a key", () => {
		const { models, providers } = modelCatalog();
		assert.deepEqual([...new Set(models.map(({ provider }) => provider))], ["openrouter"]);
		assert.equal(models.length, openRouter.length);
		assert.equal(providers.find(({ id }) => id === "zai")?.keyPresent, false);
	});

	it("notices a chosen model that has gone or lost its key", () => {
		const catalog = modelCatalog();
		const gone = { model: { provider: "openrouter", id: "no/such-model" } };
		assert.deepEqual(stillOffered({ ...catalog, slots: { strong: gone, cheap: choose(blind) } }), {
			cheap: choose(blind),
		});
		assert.equal(strongKeyless({ ...catalog, slots: { strong: choose(seeing) } }), false);
		assert.equal(strongKeyless({ ...catalog, slots: { strong: { model: { provider: "zai", id: "glm" } } } }), true);
		assert.equal(strongKeyless({ ...catalog, slots: {} }), false);
	});
});

describe("the model each job gets", () => {
	before(() => assert.ok(saveSection("models", { cheap: choose(seeing) }).ok));

	it("Strong and Cheap stand in for each other", () => {
		assert.equal(slotEngine("strong")?.model, `openrouter:${seeing.id}`);
		assert.ok(saveSection("models", { strong: choose(blind), cheap: choose(seeing) }).ok);
		assert.equal(slotEngine("strong")?.model, `openrouter:${blind.id}`);
		assert.equal(slotEngine("cheap", "off")?.model, `openrouter:${seeing.id}`);
	});

	it("pictures go to the first chosen model that can see", () => {
		assert.equal(pictureEngine()?.model.id, seeing.id);
		assert.ok(saveSection("models", { strong: choose(blind) }).ok);
		assert.equal(pictureEngine()?.model.id, blind.id);
	});

	it("a model nobody offers cannot be chosen", () => {
		const saved = saveSection("models", { strong: { model: { provider: "openrouter", id: "no/such-model" } } });
		assert.equal(saved.ok, false);
	});
});

describe("thinking levels", () => {
	const spec = { provider: "openrouter", id: "z-ai/glm-5.3-flash" };

	it("move to the nearest level the model has", () => {
		assert.equal(piEngineForSpec({ ...spec, thinkingLevel: "minimal" }).level, "low");
		assert.equal(piEngineForSpec(spec).level, "low");
		assert.throws(() => piEngineForSpec({ provider: "openrouter", id: "nope" }), /no model called nope/);
	});

	it("can be raised to a least level but not lowered by it", () => {
		const low = piEngineForSpec({ ...spec, thinkingLevel: "low" });
		assert.equal(upgradeThinkingLevel(low, "high").level, "high");
		assert.equal(upgradeThinkingLevel(low, "off"), low);
		assert.equal(withThinkingLevel(low, "off").level, "off");
	});
});
