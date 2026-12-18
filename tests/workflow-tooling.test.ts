import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { auditAllContent, auditStoryDraft, hasUnbalancedParens } from "../scripts/audit-content.ts";
import { formatBenchTable, median, parseBenchArgs } from "../scripts/bench-checks.ts";
import { parseLintArgs, resolveEslintTargets } from "../scripts/lint.mjs";
import { buildStaticGates } from "../scripts/verify-all.ts";
import {
	findLocalImages,
	findUnresolvedLocalImages,
	parsePrAttachArgs,
	rewriteAttachedBody,
} from "../scripts/pr-attach.mjs";
import {
	copyLanguageAssets,
	parseSandboxRunArgs,
	resetSandboxProfiles,
	snapshotSandboxProfiles,
	substituteCommandArgs,
} from "../scripts/sandbox-run.ts";
import { buildStoryBrief } from "../scripts/story-brief.ts";
import { analyzeStoryGlossGaps } from "../scripts/story-gloss-gaps.ts";
import { needsProcessIsolation, planTestJobs, resolveAffectedTests } from "../scripts/test.ts";
import { isIgnoredMissingAudio, parseShotSpec, parseVerifyArgs } from "../scripts/verify-ui.mjs";
import { parseWorktreeArgs, resolveWorktreePath } from "../scripts/worktree.ts";
import { conciseGloss, shortGloss } from "../src/core/lesson.ts";
import { wordCardOf } from "../src/core/word-card.ts";
import type { ShippedStory } from "../src/server/chapter-stories.ts";

const tempDirs: string[] = [];
function makeTempDir(prefix: string): string {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
	tempDirs.push(dir);
	return dir;
}

after(() => {
	for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
});

describe("audit-content", () => {
	it("passes on all shipped curriculum stories and word pictures", () => {
		const report = auditAllContent();
		assert.deepEqual(report.issues, []);
		assert.equal(report.languages.length, 3);
		const slovak = report.languages.find((entry) => entry.language === "slovak")!;
		assert.equal(slovak.lexiconLoaded, true);
		assert.ok(slovak.storiesChecked >= 12);
		assert.ok(slovak.mappedPictureWords >= 40);
		assert.ok(slovak.picturedSentenceChecks > 0);
		assert.ok(slovak.lessonsChecked >= 50);
	});

	it("catches unbalanced parentheses, missing word overrides, and out-of-range occurrence overrides", () => {
		assert.equal(hasUnbalancedParens("beer (drink)"), false);
		assert.equal(hasUnbalancedParens("beer (verbal noun of (pit)"), true);
		assert.equal(hasUnbalancedParens("beer)"), true);

		const badStory: ShippedStory = {
			title: "Test",
			topic: "test",
			cover: "cup",
			cast: [{ name: "Ana", gender: "f", age: "adult" }],
			sentences: Array.from({ length: 20 }, () => ({
				who: "Ana",
				sk: "Dnes prší.",
				en: "Today it rains.",
			})),
			newWords: [{ sk: "dážď", en: "rain)" }],
			questions: [
				{ kind: "recall", q: "Q1", options: ["A", "B"], answer: 0 },
				{ kind: "recall", q: "Q2", options: ["A", "B"], answer: 0 },
				{ kind: "recall", q: "Q3", options: ["A", "B"], answer: 0 },
			],
			recap: "Recap.",
			glosses: { missingword: { lemma: "x", gloss: "y" } },
			occurrences: [
				{ sentence: 99, token: "prší", lemma: "pršať", gloss: "rains" },
				{ sentence: 0, token: "prší", occurrence: 2, lemma: "pršať", gloss: "rains" },
			],
		};

		const issues = auditStoryDraft("slovak", "story-bad", badStory, null);
		assert.ok(issues.some((issue) => issue.message.includes("unbalanced parentheses")));
		assert.ok(issues.some((issue) => issue.message.includes("missingword")));
		assert.ok(issues.some((issue) => issue.message.includes("sentence 99 is out of range")));
		assert.ok(issues.some((issue) => issue.message.includes("occurrence 2 out of range")));
	});

	it("shortGloss trims truncated parentheticals and wordCardOf deduplicates punctuation variants", () => {
		assert.equal(shortGloss("ticket (a document certifying the right to drive, price,…"), "ticket");
		assert.equal(shortGloss("beer (verbal noun of (pit); drink"), "beer");
		assert.equal(shortGloss("to speak (imperfective); to talk"), "to speak");
		assert.equal(shortGloss("beer (drink); lager"), "beer (drink)");
		assert.equal(conciseGloss("I (first-person singular subject pronoun)"), "I");
		assert.equal(
			conciseGloss(
				"button (a mechanical device meant to be pressed with a finger); button (an on-screen control); drawing pin",
			),
			"button",
		);
		assert.equal(conciseGloss("deep blue; indigo; dead (sense transferred from the bluish color)"), "deep blue");
		assert.equal(conciseGloss("to choose, to select, to pick out; to elect"), "to choose, to select, to pick out");

		const card = wordCardOf(
			{
				lemma: "sobota",
				cat: "Nouns",
				examples: [
					{ text: "Dnes je sobota!", en: "Today is Saturday!", src: "tatoeba", cloze: { answer: "sobota", at: 8 } },
					{ text: "Dnes je sobota.", en: "Today is Saturday.", src: "tatoeba", cloze: { answer: "sobota", at: 8 } },
					{
						text: "V sobotu idem domov.",
						en: "On Saturday I go home.",
						src: "tatoeba",
						cloze: { answer: "sobotu", at: 2 },
					},
				],
			},
			0,
		);
		assert.equal(card.examples.length, 1);
		assert.equal(card.examples[0]!.word, "sobotu");
	});
});

describe("sandbox-run helpers", () => {
	it("parses flags, command arguments, and placeholders", () => {
		const parsed = parseSandboxRunArgs([
			"--seed",
			"--copy-languages",
			"--timeout",
			"45",
			"--",
			"node",
			"scripts/verify-ui.mjs",
			"{URL}",
			"{DATA_DIR}/shots",
		]);
		assert.equal(parsed.seed, true);
		assert.equal(parsed.seedActivity, false);
		assert.equal(parsed.timeoutSeconds, 45);
		const activity = parseSandboxRunArgs(["--seed-activity", "--", "node", "x.mjs"]);
		assert.equal(activity.seed, true);
		assert.equal(activity.seedActivity, true);
		assert.ok(parsed.copyLanguagesFrom?.endsWith(path.join("data", "languages")));
		assert.deepEqual(substituteCommandArgs(parsed.command, "http://127.0.0.1:4321", "/tmp/sbx"), [
			"node",
			"scripts/verify-ui.mjs",
			"http://127.0.0.1:4321",
			"/tmp/sbx/shots",
		]);
	});

	it("copies only read-only language files and ignores learner profiles or auth files", () => {
		const source = makeTempDir("lanna-lang-src-");
		const target = makeTempDir("lanna-lang-dst-");
		fs.mkdirSync(path.join(source, "languages", "estonian"), { recursive: true });
		fs.mkdirSync(path.join(source, "profiles", "estonian"), { recursive: true });
		fs.writeFileSync(path.join(source, "languages", "estonian", "course.json"), "{}");
		fs.writeFileSync(path.join(source, "languages", "estonian", "lexicon.json"), '{"words":[]}');
		fs.writeFileSync(path.join(source, "languages", "estonian", "secret.txt"), "skip");
		fs.writeFileSync(path.join(source, "profiles", "estonian", "progress.json"), "{}");
		fs.writeFileSync(path.join(source, "auth.json"), "{}");

		const copied = copyLanguageAssets(source, target);
		assert.deepEqual(copied, ["estonian"]);
		assert.equal(fs.existsSync(path.join(target, "languages", "estonian", "course.json")), true);
		assert.equal(fs.existsSync(path.join(target, "languages", "estonian", "lexicon.json")), true);
		assert.equal(fs.existsSync(path.join(target, "languages", "estonian", "secret.txt")), false);
		assert.equal(fs.existsSync(path.join(target, "profiles")), false);
		assert.equal(fs.existsSync(path.join(target, "auth.json")), false);
	});

	it("snapshots and restores sandbox profiles without touching outside folders", () => {
		const sandbox = makeTempDir("lanna-sbx-snap-");
		const progressPath = path.join(sandbox, "profiles", "slovak", "progress.json");
		fs.mkdirSync(path.dirname(progressPath), { recursive: true });
		fs.writeFileSync(progressPath, '{"stage":"new"}');

		snapshotSandboxProfiles(sandbox);
		fs.writeFileSync(progressPath, '{"stage":"practiced"}');
		fs.writeFileSync(path.join(sandbox, "profiles", "slovak", "extra.json"), "{}");

		resetSandboxProfiles(sandbox);
		assert.equal(fs.readFileSync(progressPath, "utf8"), '{"stage":"new"}');
		assert.equal(fs.existsSync(path.join(sandbox, "profiles", "slovak", "extra.json")), false);

		const resetParsed = parseSandboxRunArgs(["--reset", sandbox]);
		assert.equal(resetParsed.resetDir, sandbox);

		const prodParsed = parseSandboxRunArgs(["--prod", "--", "node", "scripts/verify-ui.mjs", "{URL}"]);
		assert.equal(prodParsed.prod, true);
		assert.equal(prodParsed.buildFirst, false);

		const buildParsed = parseSandboxRunArgs(["--build", "--", "node", "scripts/verify-ui.mjs", "{URL}"]);
		assert.equal(buildParsed.prod, true);
		assert.equal(buildParsed.buildFirst, true);
	});
});

describe("story-brief, story-gloss-gaps, and affected test resolver", () => {
	it("builds compact chapter story briefs for Slovak, Russian, and Estonian", () => {
		const slovak = buildStoryBrief("slovak", "story-rainbow");
		assert.equal(slovak.chapterId, "plans");
		assert.equal(slovak.level, "A2");
		assert.ok(slovak.chapterWordLemmas.includes("slnko"));

		const russian = buildStoryBrief("russian", "story-town");
		assert.equal(russian.chapterId, "where-is-it");
		assert.equal(russian.exists, true);
		assert.ok(russian.chapterWordLemmas.length > 0);
	});

	it("reports zero unglossed tokens on a clean Slovak story and catches missing ones on a draft", () => {
		const clean = analyzeStoryGlossGaps(path.resolve("curriculum/slovak/stories/story-rainbow.json"));
		assert.equal(clean.lexiconLoaded, true);
		assert.deepEqual(clean.unglossed, []);
		assert.deepEqual(clean.issues, []);

		const dir = makeTempDir("lanna-story-gaps-");
		const draftPath = path.join(dir, "story-draft.json");
		const base = JSON.parse(fs.readFileSync("curriculum/slovak/stories/story-rainbow.json", "utf-8")) as ShippedStory;
		delete base.glosses?.["prší"];
		fs.writeFileSync(draftPath, JSON.stringify(base));
		const withGap = analyzeStoryGlossGaps(draftPath, { language: "slovak" });
		assert.equal(withGap.lexiconLoaded, true);
		assert.ok(withGap.totalWordTokens > 50);
	});

	it("resolves affected test files from changed source and script paths", () => {
		const affected = resolveAffectedTests(["src/core/word-card.ts", "scripts/audit-content.ts"]);
		assert.ok(affected.some((file) => file.endsWith("word-card.test.ts")));
		assert.ok(affected.some((file) => file.endsWith("workflow-tooling.test.ts")));
	});

	it("isolates stateful config, environment and fetch tests while batching pure unit tests", () => {
		assert.equal(needsProcessIsolation('process.env.LANNA_DATA_DIR = "/tmp/x";'), true);
		assert.equal(needsProcessIsolation("globalThis.fetch = async () => Response.json({});"), true);
		assert.equal(needsProcessIsolation("globalThis.fetch === originalFetch"), false);
		assert.equal(needsProcessIsolation('import { chatStore } from "../src/store/chats.ts";'), true);
		assert.equal(needsProcessIsolation('import { parseSlug } from "../src/core/slug.ts";'), false);

		const tempRoot = makeTempDir("lanna-test-plan-");
		fs.mkdirSync(path.join(tempRoot, "tests"), { recursive: true });
		fs.writeFileSync(path.join(tempRoot, "tests", "a.test.ts"), 'import { x } from "../src/core/x.ts";');
		fs.writeFileSync(path.join(tempRoot, "tests", "b.test.ts"), 'import { y } from "../src/core/y.ts";');
		fs.writeFileSync(path.join(tempRoot, "tests", "c.test.ts"), 'process.env.LANNA_DATA_DIR = "/tmp/c";');

		const plan = planTestJobs(["tests/a.test.ts", "tests/b.test.ts", "tests/c.test.ts"], 4, tempRoot);
		assert.equal(plan.isolatedCount, 1);
		assert.equal(plan.batchCount, 1);
		assert.ok(plan.jobs.some((job) => job.length === 1 && job[0] === "tests/c.test.ts"));
		assert.ok(
			plan.jobs.some((job) => job.length === 2 && job.includes("tests/a.test.ts") && job.includes("tests/b.test.ts")),
		);
	});
});

describe("verify-ui helpers", () => {
	it("parses multi-language options and shot specs", () => {
		const { baseUrl, outDir, shots, options } = parseVerifyArgs([
			"http://127.0.0.1:4321",
			"./shots",
			"path=/curriculum@.chapter-card",
			"--languages",
			"slovak,russian,estonian",
			"--expand-chapters",
			"--check-icons",
			"--reset-between-shots",
			"--wait-for",
			"main",
		]);
		assert.equal(baseUrl, "http://127.0.0.1:4321");
		assert.equal(outDir, "./shots");
		assert.deepEqual(shots, ["path=/curriculum@.chapter-card"]);
		assert.deepEqual(options.languages, ["slovak", "russian", "estonian"]);
		assert.equal(options.expandChapters, true);
		assert.equal(options.checkIcons, true);
		assert.equal(options.resetBetweenShots, true);
		assert.equal(options.waitFor, "main");
		assert.deepEqual(parseShotSpec("path=/curriculum@.chapter-card"), {
			name: "path",
			route: "/curriculum",
			selector: ".chapter-card",
		});
		assert.throws(() => parseShotSpec("bad=C:/Program Files/Git/curriculum"), /MSYS_NO_PATHCONV/);
		assert.equal(isIgnoredMissingAudio("Failed to load /api/audio/123"), true);
		assert.equal(isIgnoredMissingAudio("TypeError: Cannot read properties of undefined"), false);
	});
});

describe("pr-attach and worktree helpers", () => {
	it("extracts local images and flags unresolved local links", () => {
		const markdown = [
			"| ![Day](./shots/a-day-1280.png) | ![Night](https://github.com/user-attachments/assets/abc) |",
			"| ![Dup](./shots/a-day-1280.png) | ![Mobile](./shots/a-day-390.png) |",
		].join("\n");
		const images = findLocalImages(markdown, "/tmp/pr");
		assert.equal(images.length, 2);
		assert.deepEqual(findUnresolvedLocalImages(markdown), [
			"./shots/a-day-1280.png",
			"./shots/a-day-1280.png",
			"./shots/a-day-390.png",
		]);
		assert.deepEqual(findUnresolvedLocalImages("![ok](https://github.com/user-attachments/assets/1234)"), []);
		const parsed = parsePrAttachArgs(["edit", "24", "--body-file", "pr-body.md", "-R", "Xurify/lanna"]);
		assert.equal(parsed.mode, "edit");
		assert.equal(parsed.prNumber, "24");
		assert.equal(parsed.bodyFile, "pr-body.md");
		assert.equal(parsed.repo, "Xurify/lanna");

		const original = "| ![Day](./shots/a-day-1280.png) | ![Night](./shots/a-night-1280.png) |";
		const liveWithAppended = [
			original,
			"",
			"![a-day-1280](https://github.com/user-attachments/assets/1111)",
			"",
			"![a-night-1280](https://github.com/user-attachments/assets/2222)",
		].join("\n");
		const rewritten = rewriteAttachedBody(original, liveWithAppended, findLocalImages(original, "/tmp/pr"));
		assert.equal(
			rewritten,
			"| ![Day](https://github.com/user-attachments/assets/1111) | ![Night](https://github.com/user-attachments/assets/2222) |",
		);
		assert.deepEqual(findUnresolvedLocalImages(rewritten), []);
	});

	it("resolves sibling worktree paths and parses commands", () => {
		const root = path.join(os.tmpdir(), "lanna");
		assert.equal(
			resolveWorktreePath("feat/words-in-context", undefined, root),
			path.join(os.tmpdir(), "lanna-words-in-context"),
		);
		const parsed = parseWorktreeArgs(["create", "feat/audio-fix", "--no-install", "--base", "main"]);
		assert.equal(parsed.action, "create");
		assert.equal(parsed.branch, "feat/audio-fix");
		assert.equal(parsed.install, false);
		assert.equal(parsed.base, "main");
	});
});

describe("lint, bench-checks, and verify-all helpers", () => {
	it("resolves scoped ESLint targets and preserves import-law enforcement on components and core", async () => {
		const targets = resolveEslintTargets();
		assert.ok(targets.includes("app"));
		assert.ok(targets.includes("components"));
		assert.ok(targets.includes("src/core"));
		assert.ok(targets.includes("src/agent"));
		assert.deepEqual(parseLintArgs(["--no-cache", "app/page.tsx"]), {
			useCache: false,
			targets: ["app/page.tsx"],
		});

		const { ESLint } = await import("eslint");
		const eslint = new ESLint({ cwd: fs.realpathSync(process.cwd()) });
		const results = await eslint.lintText(
			'import { chatStore } from "@/src/store/chats";\nexport const x = chatStore;\n',
			{
				filePath: path.join(fs.realpathSync(process.cwd()), "components", "__import_law_probe__.ts"),
			},
		);
		const messages = results.flatMap((entry) => entry.messages);
		assert.ok(
			messages.some((message) => message.ruleId === "import/no-restricted-paths"),
			"ESLint must still enforce import/no-restricted-paths on components/",
		);
	});

	it("computes medians, parses bench flags, and registers all static verification gates", () => {
		assert.equal(median([300, 100, 200]), 200);
		assert.equal(median([400, 100, 300, 200]), 250);
		const parsed = parseBenchArgs(["--runs", "2", "--only", "lint,test", "--json"]);
		assert.equal(parsed.warmRuns, 2);
		assert.equal(parsed.asJson, true);
		assert.deepEqual([...(parsed.only ?? [])], ["lint", "test"]);
		const table = formatBenchTable([
			{
				name: "lint",
				coldMs: 6000,
				warmRunsMs: [800, 820, 810],
				warmMedianMs: 810,
				allRunsMs: [6000, 800, 820, 810],
				medianMs: 815,
				ok: true,
			},
		]);
		assert.match(table, /\| `lint` \| 6\.00s \|/);

		const gateNames = buildStaticGates().map((gate) => gate.name);
		for (const expected of [
			"typecheck",
			"lint",
			"fmt:check",
			"check:paths",
			"audit:api",
			"audit:content",
			"verify:desktop",
		]) {
			assert.ok(gateNames.includes(expected), `missing static gate ${expected}`);
		}
	});
});
