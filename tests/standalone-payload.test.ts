import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import zlib from "node:zlib";
import configure from "../next.config.ts";
import { auditStandalonePayload } from "../scripts/payload-audit.mjs";
import {
	KEEP_AT_ROOT,
	compressStandaloneCurriculum,
	curateStandalone,
	pruneStandalonePayload,
} from "../scripts/standalone-payload.mjs";

function payload(names: string[]): string {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-payload-"));
	for (const name of names) {
		fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
		fs.writeFileSync(path.join(dir, name), "x");
	}
	return dir;
}

describe("the standalone server payload", () => {
	it("keeps the server and drops the repo the trace swept in", () => {
		const dir = payload([
			"server.js",
			"package.json",
			"node_modules/next/index.js",
			"data/chats/a.json",
			"auth.json",
			"docs/remote-access.md",
			"_handoff/shot.png",
			"tests/server-port.test.ts",
		]);
		const removed = curateStandalone(dir);

		assert.deepEqual(removed.sort(), ["_handoff", "auth.json", "data", "docs", "tests"]);
		assert.equal(fs.existsSync(path.join(dir, "server.js")), true);
		assert.equal(fs.existsSync(path.join(dir, "package.json")), true);
		assert.equal(fs.existsSync(path.join(dir, "node_modules", "next", "index.js")), true);
		assert.equal(fs.existsSync(path.join(dir, "data")), false);

		fs.rmSync(dir, { recursive: true, force: true });
	});

	it("keeps every repo path the next config includes for the server", () => {
		const nextConfig = configure("phase-production-build");
		for (const pattern of nextConfig.outputFileTracingIncludes!["*"]!) {
			if (pattern.startsWith("node_modules/")) continue;
			assert.equal(KEEP_AT_ROOT.has(pattern.split("/")[0]!), true, pattern);
		}
	});

	it("prunes non-runtime trace artifacts, sourcemaps, unused server packages, and repo sources", () => {
		const dir = payload([
			"server.js",
			".next/server/app/page.js",
			".next/server/app/page.js.nft.json",
			".next/server/app/api/route.js.map",
			".next/server/app/api/review/build-manifest.json",
			".next/server/app/api/review/app-paths-manifest.json",
			".next/server/app-paths-manifest.json",
			"node_modules/@shikijs/langs/dist/cpp.mjs",
			"node_modules/sharp/dist/output.cjs",
			"node_modules/next/dist/server/capsize-font-metrics.json",
			"node_modules/next/dist/server/next-server.js",
			"node_modules/next/dist/server/dev/hot-reloader-turbopack.js",
			"node_modules/next/dist/server/dev/browser-logs/file-logger.js",
			"node_modules/pdfjs-dist/legacy/build/pdf.mjs",
			"node_modules/pdfjs-dist/legacy/build/pdf.min.mjs",
			"node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
			"node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs",
			"node_modules/pdfjs-dist/legacy/build/pdf.mjs.map",
			"node_modules/pdfjs-dist/legacy/web/pdf_viewer.mjs",
			"node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf",
			"node_modules/@google/genai/dist/node/index.mjs",
			"node_modules/@google/genai/dist/node/index.cjs",
			"node_modules/bignumber.js/bignumber.js",
			"node_modules/bignumber.js/bignumber.mjs",
			"node_modules/bignumber.js/doc/API.html",
			"node_modules/bignumber.js/types.d.ts",
			"node_modules/bignumber.js/README.md",
			"src/agent/prompts/chat/10-chat.md",
			"src/server/watch.ts",
			"scripts/spotify_helper.py",
			"scripts/eval-grading.ts",
			".claude/skills/slovak-language/references/nouns.md",
			".claude/skills/slovak-language/SKILL.md",
			"skills/add-language/SKILL.md",
		]);
		fs.writeFileSync(
			path.join(dir, "node_modules/pdfjs-dist/legacy/build/pdf.min.mjs"),
			"export const ok = 1;\n//# sourceMappingURL=pdf.min.mjs.map",
		);
		fs.writeFileSync(path.join(dir, "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs"), "export const w = 1;");

		try {
			const stats = pruneStandalonePayload(dir);
			assert.ok(stats.totalFreed > 0);
			assert.equal(fs.existsSync(path.join(dir, ".next/server/app/page.js")), true);
			assert.equal(fs.existsSync(path.join(dir, ".next/server/app/page.js.nft.json")), false);
			assert.equal(fs.existsSync(path.join(dir, ".next/server/app/api/route.js.map")), false);
			assert.equal(fs.existsSync(path.join(dir, ".next/server/app/api/review/build-manifest.json")), false);
			assert.equal(fs.existsSync(path.join(dir, ".next/server/app/api/review/app-paths-manifest.json")), false);
			assert.equal(fs.existsSync(path.join(dir, ".next/server/app-paths-manifest.json")), true);
			assert.equal(fs.existsSync(path.join(dir, "node_modules/@shikijs")), false);
			assert.equal(fs.existsSync(path.join(dir, "node_modules/sharp")), false);
			assert.equal(fs.existsSync(path.join(dir, "node_modules/next/dist/server/capsize-font-metrics.json")), false);
			assert.equal(fs.existsSync(path.join(dir, "node_modules/next/dist/server/next-server.js")), true);
			assert.equal(fs.existsSync(path.join(dir, "node_modules/next/dist/server/dev/hot-reloader-turbopack.js")), false);
			assert.equal(
				fs.existsSync(path.join(dir, "node_modules/next/dist/server/dev/browser-logs/file-logger.js")),
				true,
			);
			assert.equal(
				fs.readFileSync(path.join(dir, "node_modules/pdfjs-dist/legacy/build/pdf.mjs"), "utf8"),
				"export const ok = 1;",
			);
			assert.equal(fs.existsSync(path.join(dir, "node_modules/pdfjs-dist/legacy/build/pdf.min.mjs")), false);
			assert.equal(fs.existsSync(path.join(dir, "node_modules/pdfjs-dist/legacy/web")), false);
			assert.equal(
				fs.existsSync(path.join(dir, "node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf")),
				true,
			);
			assert.equal(fs.existsSync(path.join(dir, "node_modules/@google/genai/dist/node/index.mjs")), true);
			assert.equal(fs.existsSync(path.join(dir, "node_modules/@google/genai/dist/node/index.cjs")), false);
			assert.equal(fs.existsSync(path.join(dir, "node_modules/bignumber.js/bignumber.js")), true);
			assert.equal(fs.existsSync(path.join(dir, "node_modules/bignumber.js/bignumber.mjs")), false);
			assert.equal(fs.existsSync(path.join(dir, "node_modules/bignumber.js/doc")), false);
			assert.equal(fs.existsSync(path.join(dir, "node_modules/bignumber.js/types.d.ts")), false);
			assert.equal(fs.existsSync(path.join(dir, "node_modules/bignumber.js/README.md")), false);
			assert.equal(fs.existsSync(path.join(dir, "src/agent/prompts/chat/10-chat.md")), true);
			assert.equal(fs.existsSync(path.join(dir, "src/server/watch.ts")), false);
			assert.equal(fs.existsSync(path.join(dir, "scripts/spotify_helper.py")), true);
			assert.equal(fs.existsSync(path.join(dir, "scripts/eval-grading.ts")), false);
			assert.equal(fs.existsSync(path.join(dir, ".claude/skills/slovak-language/references/nouns.md")), true);
			assert.equal(fs.existsSync(path.join(dir, ".claude/skills/slovak-language/SKILL.md")), false);
			assert.equal(fs.existsSync(path.join(dir, "skills")), false);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	it("drops links Turbopack left to packages the payload no longer has", () => {
		const dir = payload(["node_modules/pdfjs-dist/package.json", ".next/server/app/page.js"]);
		const links = path.join(dir, ".next", "node_modules");
		fs.mkdirSync(links, { recursive: true });
		fs.mkdirSync(path.join(dir, "node_modules", "shiki"));
		fs.symlinkSync(
			path.join("..", "..", "node_modules", "pdfjs-dist"),
			path.join(links, "pdfjs-dist-29912611"),
			"junction",
		);
		fs.symlinkSync(path.join("..", "..", "node_modules", "shiki"), path.join(links, "shiki-43d062b6"), "junction");

		try {
			const stats = pruneStandalonePayload(dir);
			assert.deepEqual(stats.danglingLinks, [path.join(links, "shiki-43d062b6")]);
			assert.deepEqual(fs.readdirSync(links), ["pdfjs-dist-29912611"]);
			assert.equal(fs.existsSync(path.join(links, "pdfjs-dist-29912611", "package.json")), true);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	it("compresses standalone curriculum assets cleanly and preserves runtime fields", () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-curriculum-"));
		const slovakDir = path.join(dir, "curriculum", "slovak");
		fs.mkdirSync(slovakDir, { recursive: true });
		fs.writeFileSync(path.join(slovakDir, "ud-verb-forms.json"), "{}");
		fs.writeFileSync(path.join(slovakDir, "seed-source.json"), "{}");
		fs.writeFileSync(
			path.join(slovakDir, "world.json"),
			JSON.stringify({ title: "Bratislava", places: ["Hrad"] }, null, 2),
		);
		fs.writeFileSync(
			path.join(slovakDir, "lexicon.json"),
			JSON.stringify(
				{
					words: [
						{
							slug: "ahoj",
							sk: "ahoj",
							en: "hello",
							cat: "Phrases",
							related: [],
							examples: [
								{
									sk: "Ahoj, ako sa máš?",
									en: "Hi, how are you?",
									src: "curated",
									tatoebaId: 123,
									cloze: { answer: "Ahoj", at: 0 },
								},
								{ sk: "Bad sentence", en: "Bad", rejected: true },
							],
						},
					],
				},
				null,
				2,
			),
		);
		fs.writeFileSync(
			path.join(slovakDir, "wiki-audio.json"),
			JSON.stringify(
				{
					base: "https://example.invalid/audio",
					clips: {
						"Ahoj, ako sa máš?": { kind: "example", hash: "00112233445566778899" },
						ahoj: { kind: "lemma", hash: "aabbccddeeff00112233" },
					},
				},
				null,
				2,
			),
		);

		try {
			const result = compressStandaloneCurriculum(dir);
			assert.ok(result.freedBytes > 0);
			assert.equal(result.lexiconPayloads.get("slovak")?.byteLength, result.lexiconUnpackedBytes.get("slovak"));
			assert.equal(fs.existsSync(path.join(slovakDir, "ud-verb-forms.json")), false);
			assert.equal(fs.existsSync(path.join(slovakDir, "seed-source.json")), false);
			assert.equal(fs.existsSync(path.join(slovakDir, "lexicon.json")), false);
			assert.equal(fs.existsSync(path.join(slovakDir, "wiki-audio.json")), false);
			assert.equal(
				fs.readFileSync(path.join(slovakDir, "world.json"), "utf8"),
				'{"title":"Bratislava","places":["Hrad"]}',
			);

			const unpackedLexicon = JSON.parse(
				zlib.brotliDecompressSync(fs.readFileSync(path.join(slovakDir, "lexicon.json.br"))).toString("utf8"),
			);
			assert.equal(unpackedLexicon.words.length, 1);
			assert.equal("related" in unpackedLexicon.words[0], false);
			assert.equal(unpackedLexicon.words[0].examples.length, 1);
			assert.equal("tatoebaId" in unpackedLexicon.words[0].examples[0], false);
			assert.deepEqual(unpackedLexicon.words[0].examples[0].c, [0, 4]);

			const unpackedWiki = JSON.parse(
				zlib.brotliDecompressSync(fs.readFileSync(path.join(slovakDir, "wiki-audio.json.br"))).toString("utf8"),
			);
			assert.deepEqual(unpackedWiki, {
				base: "https://example.invalid/audio",
				e: { "Ahoj, ako sa máš?": "00112233445566778899" },
				l: { ahoj: "aabbccddeeff00112233" },
			});

			const audit = auditStandalonePayload(dir);
			assert.equal(audit.totalFiles, 3);
			assert.ok(audit.totalBytes > 0);
			assert.ok(audit.zipLikeGzipBytes > 0);
			assert.ok(audit.streamGzipBytes > 0);
			assert.equal(audit.topLevel[0]?.name, "curriculum");
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});
