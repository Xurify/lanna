import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import {
	builderProblems,
	feedNames,
	feedProblems,
	fileProblems,
	findDraft,
	readReleases,
	releaseFileNames,
	type Platform,
	type Release,
} from "../scripts/verify-release.ts";

const yaml = createRequire(import.meta.url)("js-yaml") as { load(source: string): unknown };
const VERSION = "0.1.3";
const CHECKSUM = `${"A".repeat(86)}==`;
const SIZE = 10;

function draft(platforms?: readonly Platform[]): Release {
	const files = releaseFileNames(VERSION, platforms).map((name, id) => ({ id, name, size: SIZE, state: "uploaded" }));
	return { id: 1, tag: `v${VERSION}`, draft: true, files };
}

function feed(...installers: string[]): string {
	const files = installers.map((url) => ({ url, sha512: CHECKSUM, size: SIZE }));
	return JSON.stringify({ version: VERSION, files, path: installers[0], sha512: CHECKSUM });
}

const FEEDS = {
	"latest-mac.yml": feed(`Lanna-${VERSION}-arm64-mac.zip`, `Lanna-${VERSION}-arm64.dmg`),
	"latest.yml": feed(`Lanna-${VERSION}-x64-setup.exe`),
	"latest-linux.yml": feed(`Lanna-${VERSION}-amd64.deb`, `Lanna-${VERSION}-x86_64.AppImage`),
};

describe("a draft release", () => {
	it("is fit to publish with all 11 files, or with the 6 for Windows and Linux", () => {
		const everywhere = draft();
		assert.equal(everywhere.files.length, 11);
		assert.deepEqual(fileProblems(everywhere, VERSION), []);
		assert.deepEqual(feedProblems(everywhere, VERSION, FEEDS), []);
		const withoutMac = draft(["win", "linux"]);
		assert.equal(withoutMac.files.length, 6);
		assert.deepEqual(fileProblems(withoutMac, VERSION, ["win", "linux"]), []);
		assert.deepEqual(feedNames(VERSION, ["win", "linux"]), ["latest.yml", "latest-linux.yml"]);
	});

	it("is refused for a missing, stray, repeated or half-uploaded file", () => {
		const broken = draft();
		const [first, second] = broken.files;
		broken.files.shift();
		broken.files.push({ ...second!, id: 98 }, { id: 99, name: "Lanna-0.1.2-arm64.dmg", size: 0, state: "starter" });
		assert.deepEqual(fileProblems(broken, VERSION), [
			`${first!.name} is missing`,
			`${second!.name} is there twice`,
			"Lanna-0.1.2-arm64.dmg does not belong to 0.1.3",
			"Lanna-0.1.2-arm64.dmg did not finish uploading (starter, 0 bytes)",
		]);
	});

	it("is refused when a feed points the updater anywhere but at the release's own files", () => {
		const problemsWith = (name: keyof typeof FEEDS, source: string) =>
			feedProblems(draft(), VERSION, { ...FEEDS, [name]: source }).length;
		const installer = `Lanna-${VERSION}-x64-setup.exe`;
		assert.ok(problemsWith("latest.yml", feed(`https://elsewhere.example/${installer}`)));
		assert.ok(problemsWith("latest.yml", feed(`../${installer}`)));
		assert.ok(problemsWith("latest.yml", FEEDS["latest.yml"].replace(CHECKSUM, "short")));
		assert.ok(problemsWith("latest.yml", FEEDS["latest.yml"].replace(VERSION, "0.1.2")));
		assert.ok(problemsWith("latest.yml", FEEDS["latest.yml"].replace(`"size":${SIZE}`, '"size":11')));
		assert.ok(problemsWith("latest.yml", ""));
		assert.ok(problemsWith("latest-mac.yml", feed(`Lanna-${VERSION}-arm64.dmg`, `Lanna-${VERSION}-arm64-mac.zip`)));
	});

	it("is the only one for its version, and not published yet", () => {
		const other = { ...draft(), tag: "v0.1.2" };
		assert.equal(findDraft([other, draft()], VERSION).tag, "v0.1.3");
		assert.equal(findDraft([{ ...draft(), tag: VERSION }], VERSION).tag, VERSION);
		assert.throws(() => findDraft([other], VERSION), /no release/);
		assert.throws(() => findDraft([draft(), { ...draft(), tag: VERSION }], VERSION), /2 releases/);
		assert.throws(() => findDraft([{ ...draft(), draft: false }], VERSION), /already published/);
	});

	it("reads GitHub's pages, and stops at anything it cannot read", () => {
		const release = {
			id: 7,
			tag_name: "v0.1.3",
			draft: true,
			assets: [{ id: 1, name: "a", size: 2, state: "uploaded" }],
		};
		assert.equal(readReleases(JSON.stringify([[release], [release]])).length, 2);
		assert.throws(() => readReleases("{}"), /not a list/);
		assert.throws(() => readReleases(JSON.stringify([[{ ...release, draft: "yes" }]])), /cannot read/);
	});
});

it("the file names still follow from electron-builder.yml", () => {
	const config = yaml.load(fs.readFileSync("electron-builder.yml", "utf8"));
	assert.deepEqual(builderProblems(config), []);
	assert.equal(builderProblems({ ...(config as object), productName: "Other" }).length, 1);
});
