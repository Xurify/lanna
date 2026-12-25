// Runs in a child of scripts/smoke-provider-runtime.mjs, once in Node and once in Electron's own Node:
//
//   provider-probe.mjs <packaged server folder>
//
// Starts every kind of model request pi-ai can make and stops each one in onPayload, just before it would be
// sent. That loads the real provider code, so a module the build left out fails here and not at a learner's desk.

import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire, registerHooks, syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fs.realpathSync(process.argv[2]);
const loaded = new Set();
let networkAttempts = 0;

function refuseTheNetwork() {
	const refuse = () => {
		networkAttempts += 1;
		throw new Error("The provider check runs without a network.");
	};
	const doors = {
		http: ["request", "get"],
		https: ["request", "get"],
		net: ["connect", "createConnection"],
		tls: ["connect"],
		dgram: ["createSocket"],
		dns: ["lookup", "resolve", "resolve4", "resolve6"],
		"dns/promises": ["lookup", "resolve", "resolve4", "resolve6"],
	};
	const require = createRequire(import.meta.url);
	for (const [name, functions] of Object.entries(doors))
		for (const door of functions) require(`node:${name}`)[door] = refuse;
	require("node:net").Socket.prototype.connect = refuse;
	syncBuiltinESMExports();
	globalThis.fetch = refuse;
	globalThis.WebSocket = class {
		constructor() {
			refuse();
		}
	};
}

function keepModulesInside() {
	registerHooks({
		resolve(specifier, context, next) {
			const found = next(specifier, context);
			if (found.url.startsWith("node:")) return found;
			const file = fs.realpathSync(fileURLToPath(found.url));
			assert.ok(file.startsWith(root + path.sep), `This module is not in the packaged server: ${file}`);
			loaded.add(file.slice(root.length + 1).replaceAll(path.sep, "/"));
			return found;
		},
	});
}

const entry = pathToFileURL(path.join(root, "node_modules/@earendil-works/pi-ai/dist/index.js"));

async function providerNamed(name, factory) {
	return (await import(new URL(`providers/${name}.js`, entry).href))[factory]();
}

async function reachesTheWire(name, start) {
	let payloads = 0;
	const stopped = `stopped before sending (${name})`;
	const reply = await start({
		messages: [{ role: "user", content: "Hello", timestamp: 0 }],
		onPayload: () => {
			payloads += 1;
			throw new Error(stopped);
		},
	});
	assert.equal(reply.errorMessage, stopped, `${name} failed before it had a request to send`);
	assert.equal(payloads, 1, name);
}

async function checkWithKey([name, factory]) {
	const { createModels } = await import(entry.href);
	const provider = await providerNamed(name, factory);
	const models = createModels();
	models.setProvider(provider);
	const model = provider.getModels().find(({ api }) => api === "google-generative-ai");
	assert.ok(model, `${name} lists no Google model`);
	await reachesTheWire(name, ({ messages, onPayload }) =>
		models.streamSimple(model, { messages }, { apiKey: "not-a-key", onPayload }).result(),
	);
	console.log(`${name}: ready with a key`);
}

async function checkWithSignIn([name, factory, access, baseUrl]) {
	const provider = await providerNamed(name, factory);
	const models = provider.getModels();
	const signIn = await provider.auth.oauth.toAuth({
		type: "oauth",
		access,
		refresh: "not-a-token",
		expires: Date.now() + 3_600_000,
		availableModelIds: models.map(({ id }) => id),
	});
	assert.equal(signIn.apiKey, access);
	if (baseUrl) assert.equal(signIn.baseUrl, baseUrl);
	const onePerApi = [...new Map(models.map((model) => [model.api, model])).values()];
	await Promise.all(
		onePerApi.map((model) =>
			reachesTheWire(`${name}, ${model.api}`, ({ messages, onPayload }) =>
				provider
					.streamSimple(
						{ ...model, ...(signIn.baseUrl ? { baseUrl: signIn.baseUrl } : {}) },
						{ messages },
						{ ...signIn, maxRetries: 0, onPayload },
					)
					.result(),
			),
		),
	);
	console.log(`${name}: ready with a sign-in, ${onePerApi.length} APIs`);
}

refuseTheNetwork();
keepModulesInside();
await Promise.all([
	...[
		["google", "googleProvider"],
		["opencode", "opencodeProvider"],
		["opencode-go", "opencodeGoProvider"],
	].map(checkWithKey),
	...[
		[
			"github-copilot",
			"githubCopilotProvider",
			"tid=offline;proxy-ep=proxy.individual.githubcopilot.com;",
			"https://api.individual.githubcopilot.com",
		],
		["xai", "xaiProvider", "not-a-token"],
		["openai", "openaiProvider", "not-a-token"],
	].map(checkWithSignIn),
]);
for (const name of ["@google/genai", "google-auth-library", "gcp-metadata", "json-bigint", "bignumber.js"])
	assert.ok(
		[...loaded].some((file) => file.includes(`node_modules/${name}/`)),
		`Google sign-in never loaded ${name}`,
	);
assert.equal(networkAttempts, 0, "A provider tried to reach the network.");
console.log(`providers ready: ${loaded.size} modules, all from the packaged server`);
