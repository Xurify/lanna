/** JS matcher + config-policy regressions; native Turbopack needs the real payload gate. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, it } from "node:test";
import configure from "../next.config.ts";

const nextConfig = configure("phase-production-build");
const require = createRequire(import.meta.url);
// Use Next's actual bundled matcher, not a different glob implementation.
const picomatch = require("next/dist/compiled/picomatch");
const { makeIgnoreFn } = require("next/dist/build/collect-build-traces");
const patterns = nextConfig.outputFileTracingExcludes!["*"];

describe("standalone JavaScript tracing exclusions and native workaround policy", () => {
	for (const windows of [false, true]) {
		const root = windows ? "C:\\build\\lanna" : "/build/lanna";
		const file = (relative: string) =>
			root + (windows ? "\\" : "/") + (windows ? relative.replaceAll("/", "\\") : relative);
		const ignored = picomatch(patterns, { contains: true, dot: true, windows });
		it(`excludes genuine data directories and secrets (${windows ? "Windows" : "POSIX"})`, () => {
			for (const relative of [
				"data/canary.json",
				"nested/data/private.json",
				"auth.json",
				".env",
				".env.local",
				"subscriptions.json",
				"subscriptions.json.fixture.tmp",
			]) {
				assert.equal(ignored(file(relative)), true, relative);
			}
			// The explicit includes remain necessary: this raw ignore still matches SDK data.
			assert.equal(ignored(file("node_modules/@earendil-works/pi-ai/dist/providers/data/models.json")), true);
			assert.ok(
				nextConfig.outputFileTracingIncludes!["*"]!.includes(
					"node_modules/@earendil-works/pi-ai/dist/providers/data/**/*",
				),
			);
		});
		it(`does not confuse dependency suffixes with data directories (${windows ? "Windows" : "POSIX"})`, () => {
			for (const relative of [
				"node_modules/gcp-metadata/build/src/index.js",
				"node_modules/form-data/lib/form_data.js",
				"node_modules/@swc/helpers/_/_ts_metadata.js",
				"node_modules/@swc/helpers/_/_ts_metadata/index.js",
				"node_modules/somedata/runtime.js",
			]) {
				assert.equal(ignored(file(relative)), false, relative);
				assert.equal(
					picomatch("data/**/*", { contains: true, dot: true, windows })(
						file("node_modules/gcp-metadata/build/src/index.js"),
					),
					true,
					"old pattern must reproduce the bug",
				);
			}
		});
	}
	it("uses the installed Next JavaScript early-ignore function on the host platform", () => {
		const root = process.cwd();
		const ignore = makeIgnoreFn(root, patterns);
		assert.equal(ignore(`${root}/data/private.json`), true);
		assert.equal(ignore(`${root}/node_modules/gcp-metadata/build/src/index.js`), false);
	});
	it("preserves all secret exclusions and client-only server excludes exactly", () => {
		assert.deepEqual(patterns, [
			"**/data/**/*",
			"auth.json",
			"subscriptions.json*",
			".env*",
			"node_modules/@shikijs/**/*",
			"node_modules/shiki/**/*",
			"node_modules/oniguruma-to-es/**/*",
			"node_modules/oniguruma-parser/**/*",
			"node_modules/sharp/**/*",
			"node_modules/@img/**/*",
			"node_modules/pdfjs-dist/**/*.map",
		]);
	});
	it("retains exactly the narrow native-Turbopack closure workaround and existing runtime includes", () => {
		assert.deepEqual(nextConfig.outputFileTracingIncludes!["*"], [
			"curriculum/**/*",
			"src/agent/prompts/**/*",
			"scripts/spotify_helper.py",
			".claude/skills/{slovak,russian,eesti}-language/references/*.md",
			"node_modules/pdfjs-dist/package.json",
			"node_modules/pdfjs-dist/legacy/build/pdf.mjs",
			"node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
			"node_modules/pdfjs-dist/legacy/build/pdf.min.mjs",
			"node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs",
			"node_modules/pdfjs-dist/standard_fonts/**/*",
			"node_modules/@napi-rs/canvas-*/**/*",
			"node_modules/@earendil-works/pi-ai/dist/providers/data/**/*",
			"node_modules/@earendil-works/pi-ai/dist/auth/oauth/{load,github-copilot,xai,device-code,openai-chatgpt,pkce}.js",
			"node_modules/@earendil-works/pi-ai/dist/utils/{oauth-page,provider-env}.js",
			"node_modules/@earendil-works/pi-ai/dist/utils/sleep.js",
			"node_modules/@earendil-works/pi-agent-core/dist/**/*.json",
			"node_modules/gcp-metadata/**/*",
			"node_modules/json-bigint/**/*",
			"node_modules/bignumber.js/**/*",
		]);
	});
	it("every repo file the server reads at runtime is matched by an include", () => {
		const repoIncludes = nextConfig.outputFileTracingIncludes!["*"]!.filter(
			(pattern) => !pattern.startsWith("node_modules/"),
		);
		const included = picomatch(repoIncludes, { dot: true });
		const referenceChapters = fs
			.readdirSync(path.join(process.cwd(), ".claude", "skills", "slovak-language", "references"))
			.map((name) => `.claude/skills/slovak-language/references/${name}`);
		assert.ok(referenceChapters.length > 0);
		for (const file of ["scripts/spotify_helper.py", ...referenceChapters]) {
			assert.equal(fs.existsSync(path.join(process.cwd(), file)), true, file);
			assert.equal(included(file), true, file);
		}
	});
	it("limits the workaround to its three packages, never learner data or unrelated dependencies", () => {
		const closure = nextConfig.outputFileTracingIncludes!["*"]!.slice(-3);
		const included = picomatch(closure, { dot: true });
		for (const file of [
			"node_modules/gcp-metadata/build/src/index.js",
			"node_modules/json-bigint/lib/parse.js",
			"node_modules/bignumber.js/bignumber.js",
		])
			assert.equal(included(file), true, file);
		for (const file of [
			"data/private.json",
			"nested/data/private.json",
			"auth.json",
			".env.local",
			"node_modules/unrelated/runtime.js",
			"node_modules/gcp-metadata-lookalike/index.js",
		])
			assert.equal(included(file), false, file);
	});
});
