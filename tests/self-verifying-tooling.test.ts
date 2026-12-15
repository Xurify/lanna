import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import {
	auditAllContent,
	auditLanguageHygiene,
	findMixedScriptTokens,
	loadAuditLexiconWithSource,
} from "../scripts/audit-content.ts";
import { measureRouteBundles } from "../scripts/check-bundle.mjs";
import { auditRepoPaths, runCrossDriveSelfTest, scanSourceForPathIssues } from "../scripts/check-paths.ts";
import {
	buildWatchFixtures,
	FIXTURE_FAILED_ID,
	FIXTURE_TIKTOK_ID,
	FIXTURE_YOUTUBE_ID,
} from "../scripts/fixtures/watch-media.ts";
import { copyLanguageAssets, seedAddedLanguageProfiles } from "../scripts/sandbox-run.ts";
import { seedWatchFixtures } from "../scripts/seed-watch.ts";
import { extractMainChannels, extractPreloadChannels, verifyDesktopStatic } from "../scripts/verify-desktop.mjs";
import { measurePageLayout, parseVerifyArgs } from "../scripts/verify-ui.mjs";
import { isStrictSubpath, isWithinDir } from "../src/core/path-safety.ts";
import { patchGlobals } from "./helpers/globals.ts";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
	tempDirs.push(dir);
	return dir;
}

after(() => {
	for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
});

describe("cross-drive path safety", () => {
	it("treats paths on different Windows drives as outside the parent directory", () => {
		runCrossDriveSelfTest();
		assert.equal(isWithinDir("E:\\worktrees\\lanna", "C:\\Temp\\sandbox", path.win32), false);
		assert.equal(isStrictSubpath("E:\\worktrees\\lanna", "E:\\worktrees\\lanna\\data", path.win32), true);
		assert.equal(isStrictSubpath("E:\\worktrees\\lanna", "E:\\worktrees\\lanna", path.win32), false);
		assert.equal(isWithinDir("E:\\worktrees\\lanna", "E:\\worktrees\\lanna\\..notes.pdf", path.win32), true);
	});

	it("flags unsafe path.relative containment checks and hardcoded /tmp paths", () => {
		const callExpr = `${"path"}.relative(root, target)`;
		const unsafeSource = `
			const relative = ${callExpr};
			if (!relative.startsWith("..")) throw new Error("inside");
		`;
		const issues = scanSourceForPathIssues(unsafeSource, "src/server/example.ts");
		assert.equal(issues.length, 1);
		assert.equal(issues[0]?.kind, "unsafe-relative");

		const safeSource = `
			const relative = ${callExpr};
			if (!relative.startsWith("..") && !path.isAbsolute(relative)) throw new Error("inside");
		`;
		assert.deepEqual(scanSourceForPathIssues(safeSource, "src/server/example.ts"), []);

		const tmpSource = `const out = "${"/tmp/"}lanna-cache.json";`;
		const tmpIssues = scanSourceForPathIssues(tmpSource, "src/server/example.ts");
		assert.equal(tmpIssues.length, 1);
		assert.equal(tmpIssues[0]?.kind, "hardcoded-tmp");
	});

	it("passes across the entire repository", () => {
		const report = auditRepoPaths();
		assert.deepEqual(report.issues, []);
		assert.ok(report.filesScanned > 200);
	});
});

describe("desktop static packaging and IPC verification", () => {
	it("passes on the current Electron shell and electron-builder.yml", () => {
		const report = verifyDesktopStatic();
		assert.deepEqual(report.issues, []);
		assert.equal(report.ok, true);
		assert.ok(report.stats.updaterDepsChecked >= 10);
		assert.ok(report.stats.ipcInvokeChannels >= 8);
	});

	it("extracts preload and main IPC channel names cleanly", () => {
		const preload = extractPreloadChannels(
			`ipcRenderer.invoke("lanna:foo"); ipcRenderer.send("lanna:bar"); ipcRenderer.on("lanna:baz", cb);`,
		);
		const main = extractMainChannels([
			`ipcMain.handle("lanna:foo", fn); ipcMain.on("lanna:bar", fn); win.webContents.send("lanna:baz", 1);`,
		]);
		assert.deepEqual([...preload.invoke], ["lanna:foo"]);
		assert.deepEqual([...main.handle], ["lanna:foo"]);
		assert.deepEqual([...preload.send], ["lanna:bar"]);
		assert.deepEqual([...main.on], ["lanna:bar"]);
		assert.deepEqual([...preload.on], ["lanna:baz"]);
		assert.deepEqual([...main.send], ["lanna:baz"]);
	});
});

describe("multi-language offline fixtures and script hygiene", () => {
	it("audits Slovak, Russian, and Estonian pictured words and lessons with zero issues", () => {
		const report = auditAllContent();
		assert.deepEqual(report.issues, []);
		const russian = report.languages.find((entry) => entry.language === "russian")!;
		const estonian = report.languages.find((entry) => entry.language === "estonian")!;
		assert.equal(russian.lexiconLoaded, true);
		assert.equal(estonian.lexiconLoaded, true);
		assert.ok(russian.picturedSentenceChecks >= 100);
		assert.ok(estonian.picturedSentenceChecks >= 100);
		assert.ok(russian.lessonsChecked >= 20);
		assert.ok(estonian.lessonsChecked >= 20);
		assert.ok(["real", "fixture"].includes(loadAuditLexiconWithSource("russian").source));
	});

	it("catches mixed Latin/Cyrillic characters in Russian text", () => {
		assert.deepEqual(findMixedScriptTokens("молоко́ и ма́ма"), []);
		assert.deepEqual(findMixedScriptTokens("молóко и мáма"), ["молóко", "мáма"]);
		assert.deepEqual(auditLanguageHygiene("russian"), []);
	});

	it("falls back to checked-in fixture languages when data/languages is absent", () => {
		const missingSource = path.join(makeTempDir("lanna-missing-"), "does-not-exist");
		const sandboxDir = makeTempDir("lanna-sandbox-lang-");
		const copied = copyLanguageAssets(missingSource, sandboxDir);
		assert.deepEqual(copied, ["estonian", "russian"]);
		for (const language of copied) {
			assert.equal(fs.existsSync(path.join(sandboxDir, "languages", language, "language.json")), true);
			assert.equal(fs.existsSync(path.join(sandboxDir, "languages", language, "course.json")), true);
			assert.equal(fs.existsSync(path.join(sandboxDir, "languages", language, "lexicon.json")), true);
		}
		seedAddedLanguageProfiles(sandboxDir, copied);
		assert.equal(fs.existsSync(path.join(sandboxDir, "profiles", "russian", "progress.json")), true);
		assert.equal(fs.existsSync(path.join(sandboxDir, "profiles", "estonian", "progress.json")), true);
	});
});

describe("offline Watch and TikTok fixtures", () => {
	it("builds YouTube, TikTok (@handle), translation-error, prep, sections, and discover fixtures", () => {
		const fixtures = buildWatchFixtures(new Date("2026-12-06T12:00:00Z"));
		assert.equal(fixtures.videos.length, 3);
		const tiktok = fixtures.videos.find((video) => video.id === FIXTURE_TIKTOK_ID)!;
		assert.equal(tiktok.channel, "@bratislava_daily");
		assert.ok(tiktok.url.includes("/@bratislava_daily/video/"));
		const failed = fixtures.videos.find((video) => video.id === FIXTURE_FAILED_ID)!;
		assert.equal(failed.translatedBy, "none");
		assert.ok(failed.translationError?.includes("OpenAI"));
		assert.equal(fixtures.prep.videoId, FIXTURE_YOUTUBE_ID);
		assert.equal(fixtures.sections.videoId, FIXTURE_YOUTUBE_ID);
		assert.ok(fixtures.creators.length >= 10);
	});

	it("seeds Watch fixtures into a scratch LANNA_DATA_DIR and refuses paths inside the repo", async () => {
		await assert.rejects(() => seedWatchFixtures(path.resolve("data")), /inside the repo/i);
		const scratch = makeTempDir("lanna-watch-seed-");
		const summary = await seedWatchFixtures(scratch, "slovak");
		assert.equal(summary.videosWritten, 3);
		assert.ok(summary.creatorsWritten >= 10);
		assert.ok(summary.tiktokClipBytes > 1000);
		assert.equal(
			fs.existsSync(path.join(scratch, "profiles", "slovak", "media", "audio", `${FIXTURE_TIKTOK_ID}.mp4`)),
			true,
		);
	});
});

describe("verify-ui layout flags", () => {
	it("detects wrapped, clipped and undersized dialog actions and a player covering content", () => {
		const hitArea = { position: "static", width: "auto", height: "auto" };
		const box = { left: 20, top: 300, right: 120, bottom: 344, width: 100, height: 44 };
		const save = { ...box, left: 130, right: 230 };
		const button = (textContent: string, bounds: typeof box) => ({ textContent, getBoundingClientRect: () => bounds });
		const row = {
			getBoundingClientRect: () => box,
			closest: () => ({ getBoundingClientRect: () => ({ left: 16, right: 304 }) }),
			querySelectorAll: () => [button("Cancel", box), button("Save", save)],
		};
		const main = { bottom: 500 };
		const lines = [{ top: 100, width: 50 }];
		const segments = {
			clientWidth: 240,
			scrollWidth: 240,
			querySelectorAll: () => [
				{ clientWidth: 80, scrollWidth: 80, childElementCount: 0, textContent: "Not simplified" },
			],
		};
		const restore = patchGlobals({
			window: {
				innerWidth: 320,
				innerHeight: 600,
				matchMedia: () => ({ matches: true }),
				getComputedStyle: () => hitArea,
			},
			document: {
				documentElement: { scrollWidth: 320 },
				createRange: () => ({ selectNodeContents() {}, getClientRects: () => lines }),
				querySelectorAll: (selector: string) => {
					if (selector === "[data-dialog-actions]") return [row];
					if (selector === '[role="dialog"] .q-segc') return [segments];
					return [];
				},
				querySelector: (selector: string) => ({
					getBoundingClientRect: () => (selector === "main" ? main : { top: 500 }),
				}),
			},
		});
		try {
			assert.deepEqual(measurePageLayout("/start"), []);
			Object.assign(box, { bottom: 336, height: 36 });
			assert.deepEqual(
				measurePageLayout("/start").map(({ kind }) => kind),
				["dialog-target"],
			);
			Object.assign(hitArea, { position: "absolute", width: "100px", height: "44px" });
			assert.deepEqual(measurePageLayout("/start"), []);
			Object.assign(hitArea, { position: "static" });
			Object.assign(box, { bottom: 344, height: 44 });
			Object.assign(save, { top: 350, right: 318, height: 32 });
			lines.push({ top: 120, width: 65 });
			segments.scrollWidth = 256;
			main.bottom = 530;
			assert.deepEqual(
				measurePageLayout("/start").map(({ kind }) => kind),
				["dialog-wrap", "dialog-clip", "dialog-target", "segment-overflow", "segment-label", "player-overlap"],
			);
		} finally {
			restore();
		}
	});

	it("flags page buttons that grow on touch or lack a 44 px tap area", () => {
		const hitArea = {
			position: "static",
			width: "auto",
			height: "auto",
			backgroundColor: "rgb(13, 103, 100)",
			borderTopWidth: "0px",
			boxShadow: "none",
		};
		const box = { left: 20, top: 100, right: 120, bottom: 136, width: 100, height: 36 };
		const control = {
			textContent: "Review",
			getAttribute: () => null,
			closest: () => null,
			matches: (selector: string) => selector.split(", ").includes(".q-btn"),
			getBoundingClientRect: () => box,
		};
		const restore = patchGlobals({
			window: {
				innerWidth: 390,
				innerHeight: 800,
				matchMedia: () => ({ matches: true }),
				getComputedStyle: () => hitArea,
			},
			document: {
				documentElement: { scrollWidth: 390 },
				createRange: () => ({ selectNodeContents() {}, getClientRects: () => [{ top: 110, width: 50 }] }),
				querySelectorAll: (selector: string) =>
					selector === ".q-btn, .q-hit, .q-segc button, .q-cov-remove" ? [control] : [],
				querySelector: () => null,
			},
		});
		try {
			assert.deepEqual(
				measurePageLayout("/start").map(({ kind }) => kind),
				["touch-target"],
			);
			Object.assign(hitArea, { position: "absolute", width: "100px", height: "44px" });
			assert.deepEqual(measurePageLayout("/start"), []);
			Object.assign(box, { bottom: 144, height: 44 });
			assert.deepEqual(
				measurePageLayout("/start").map(({ kind }) => kind),
				["touch-thick"],
			);
		} finally {
			restore();
		}
	});

	it("parses --check-layout and --no-shots flags", () => {
		const parsed = parseVerifyArgs([
			"http://127.0.0.1:4100",
			"./shots",
			"today=/",
			"--check-icons",
			"--check-layout",
			"--no-shots",
		]);
		assert.equal(parsed.options.checkIcons, true);
		assert.equal(parsed.options.checkLayout, true);
		assert.equal(parsed.options.noShots, true);
	});
});

describe("per-route client JS bundle checker", () => {
	it("computes raw and gzipped sizes from Next.js manifests and enforces budgets", () => {
		const fakeNext = makeTempDir("lanna-next-bundle-");
		fs.mkdirSync(path.join(fakeNext, "static", "chunks"), { recursive: true });
		fs.mkdirSync(path.join(fakeNext, "server", "app", "watch"), { recursive: true });
		fs.writeFileSync(path.join(fakeNext, "static", "chunks", "base.js"), "console.log('base');\n".repeat(50));
		fs.writeFileSync(path.join(fakeNext, "static", "chunks", "watch.js"), "console.log('watch');\n".repeat(400));
		fs.writeFileSync(
			path.join(fakeNext, "build-manifest.json"),
			JSON.stringify({ polyfillFiles: [], rootMainFiles: ["static/chunks/base.js"] }),
		);
		fs.writeFileSync(
			path.join(fakeNext, "app-path-routes-manifest.json"),
			JSON.stringify({ "/watch/page": "/watch", "/api/watch/route": "/api/watch" }),
		);
		fs.writeFileSync(
			path.join(fakeNext, "server", "app", "watch", "page_client-reference-manifest.js"),
			`globalThis.__RSC_MANIFEST = { "/watch/page": { entryJSFiles: { "[project]/app/watch/page": ["static/chunks/watch.js"] } } };`,
		);

		const passing = measureRouteBundles(fakeNext, { budgetGzipKb: 50, budgetRawKb: 50, overrides: {} });
		assert.equal(passing.ok, true);
		assert.equal(passing.routes.length, 1);
		assert.equal(passing.routes[0]?.route, "/watch");
		assert.equal(passing.routes[0]?.chunks, 2);

		const failing = measureRouteBundles(fakeNext, { budgetGzipKb: 0.01, budgetRawKb: 50, overrides: {} });
		assert.equal(failing.ok, false);
		assert.ok(failing.violations[0]?.includes("/watch"));
	});
});
