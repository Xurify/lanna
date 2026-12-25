import "./helpers/scratch-home.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, it } from "node:test";
import { PATHS, ROOT, SETTINGS_FILE, activeProfile } from "../config.ts";
import configure from "../next.config.ts";

const { outputFileTracingExcludes: excludes, outputFileTracingIncludes: includes } =
	configure("phase-production-build");
// Next.js matches these patterns with its own compiled picomatch and these options.
const picomatch = createRequire(import.meta.url)("next/dist/compiled/picomatch");
const shipped = picomatch(includes!["*"], { dot: true });

const PRIVATE = [
	"data/profile.json",
	"nested/data/chats.json",
	"auth.json",
	".env",
	".env.local",
	"subscriptions.json",
];
const LIBRARY_FILES = [
	"gcp-metadata/build/src/index.js",
	"form-data/lib/form_data.js",
	"@swc/helpers/_/_ts_metadata.js",
];

describe("the files packed with the server", () => {
	for (const windows of [false, true]) {
		const separator = windows ? "\\" : "/";
		const left = picomatch(excludes!["*"], { contains: true, dot: true, windows });
		const isLeftOut = (file: string) =>
			left((windows ? "C:/build/lanna/" : "/build/lanna/").concat(file).replaceAll("/", separator));

		it(`never hold the learner's data or keys (${windows ? "Windows" : "macOS and Linux"})`, () => {
			assert.deepEqual(
				PRIVATE.filter((file) => !isLeftOut(file)),
				[],
			);
			assert.deepEqual(PRIVATE.filter(shipped), []);
		});

		it(`keep a library whose name only ends in data (${windows ? "Windows" : "macOS and Linux"})`, () => {
			assert.deepEqual(
				LIBRARY_FILES.filter((file) => isLeftOut(`node_modules/${file}`)),
				[],
			);
		});
	}

	it("hold everything the server opens by name", () => {
		const references = ".claude/skills/slovak-language/references";
		const opened = [
			"scripts/spotify_helper.py",
			"node_modules/@earendil-works/pi-ai/dist/providers/data/models.json",
			...fs.readdirSync(references).map((name) => `${references}/${name}`),
		];
		assert.ok(opened.length > 2);
		assert.deepEqual(
			opened.filter((file) => !shipped(file)),
			[],
		);
	});
});

describe("where a learner's files live", () => {
	it("LANNA_DATA_DIR moves the data and leaves the curriculum with the app", () => {
		const data = path.resolve(process.env.LANNA_DATA_DIR!);
		assert.equal(PATHS.chats, path.join(data, "profiles", activeProfile(), "chats"));
		assert.equal(SETTINGS_FILE, path.join(data, "settings.json"));
		assert.equal(PATHS.curriculum, path.join(ROOT, "curriculum"));
	});
});
