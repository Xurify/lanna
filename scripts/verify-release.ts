// Decides whether a draft GitHub release is fit to publish. Reads only: the release list from the
// GitHub API and the update feeds electron-updater downloads. Used by `bun run release:publish` and by
// the last job of .github/workflows/release.yml:
//
//   verify-release.ts select <releases.json> --tag v1.2.3               prints the draft and its files
//   verify-release.ts verify <releases.json> <folder of feeds> --tag v1.2.3

import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const yaml = createRequire(import.meta.url)("js-yaml") as { load(source: string): unknown };

export type Platform = "mac" | "win" | "linux";
export const PLATFORMS: readonly Platform[] = ["mac", "win", "linux"];

export interface ReleaseFile {
	id: number;
	name: string;
	size: number;
	state: string;
}

export interface Release {
	id: number;
	tag: string;
	draft: boolean;
	files: ReleaseFile[];
}

type Fields = Record<string, unknown>;

function fieldsOf(value: unknown): Fields {
	return typeof value === "object" && value !== null ? (value as Fields) : {};
}

// The names electron-builder 26.15.3 gives its output for the targets in electron-builder.yml. It writes a
// blockmap beside the DMG, the ZIP and the Windows installer, and none for the two Linux packages.
interface PlatformFiles {
	feed: string;
	installers: string[];
	blockmaps: boolean;
}

function filesFor(platform: Platform, version: string): PlatformFiles {
	const named = (rest: string) => `Lanna-${version}-${rest}`;
	return {
		// Squirrel.Mac installs from the first entry of its feed, which has to be the ZIP.
		mac: { feed: "latest-mac.yml", installers: [named("arm64-mac.zip"), named("arm64.dmg")], blockmaps: true },
		win: { feed: "latest.yml", installers: [named("x64-setup.exe")], blockmaps: true },
		linux: {
			feed: "latest-linux.yml",
			installers: [named("x86_64.AppImage"), named("amd64.deb")],
			blockmaps: false,
		},
	}[platform];
}

export function releaseFileNames(version: string, platforms = PLATFORMS): string[] {
	return platforms.flatMap((platform) => {
		const { feed, installers, blockmaps } = filesFor(platform, version);
		return [feed, ...installers, ...(blockmaps ? installers.map((name) => `${name}.blockmap`) : [])];
	});
}

export function feedNames(version: string, platforms = PLATFORMS): string[] {
	return platforms.map((platform) => filesFor(platform, version).feed);
}

// `gh api --paginate --slurp` answers with a list of pages.
export function readReleases(json: string): Release[] {
	const pages: unknown = JSON.parse(json);
	if (!Array.isArray(pages)) throw new Error("GitHub's answer is not a list of releases.");
	return pages.flat().map((entry: unknown) => {
		const { id, tag_name: tag, draft, assets } = fieldsOf(entry);
		if (typeof id !== "number" || typeof tag !== "string" || typeof draft !== "boolean" || !Array.isArray(assets))
			throw new Error(`GitHub sent a release this script cannot read: ${JSON.stringify(entry)}`);
		const files = assets.map((asset: unknown) => {
			const { id: fileId, name, size, state } = fieldsOf(asset);
			if (
				typeof fileId !== "number" ||
				typeof name !== "string" ||
				typeof size !== "number" ||
				typeof state !== "string"
			)
				throw new Error(`Release ${tag} has a file this script cannot read: ${JSON.stringify(asset)}`);
			return { id: fileId, name, size, state };
		});
		return { id, tag, draft, files };
	});
}

// electron-builder uploads to a release tagged "v1.2.3" or "1.2.3", so both count as this version's.
export function findDraft(releases: readonly Release[], version: string): Release {
	const [draft, ...others] = releases.filter(({ tag }) => tag === `v${version}` || tag === version);
	if (!draft) throw new Error(`There is no release for ${version}. The workflow's draft job should have made one.`);
	if (others.length > 0)
		throw new Error(`${others.length + 1} releases claim ${version}. Keep one and delete the rest.`);
	if (!draft.draft) throw new Error(`${draft.tag} is already published.`);
	return draft;
}

export function fileProblems(draft: Release, version: string, platforms = PLATFORMS): string[] {
	const wanted = new Set(releaseFileNames(version, platforms));
	const names = draft.files.map(({ name }) => name);
	return [
		...[...wanted].filter((name) => !names.includes(name)).map((name) => `${name} is missing`),
		...draft.files.flatMap(({ name, size, state }, index) => [
			...(wanted.has(name) ? [] : [`${name} does not belong to ${version}`]),
			...(names.indexOf(name) === index ? [] : [`${name} is there twice`]),
			...(state === "uploaded" && size > 0 ? [] : [`${name} did not finish uploading (${state}, ${size} bytes)`]),
		]),
	];
}

const SHA512_IN_BASE64 = /^[A-Za-z0-9+/]{86}==$/;

function problemsInFeed(source: string, version: string, installers: readonly string[], draft: Release): string[] {
	const feed = fieldsOf(yaml.load(source));
	const entries = (Array.isArray(feed.files) ? feed.files : []).map(fieldsOf);
	const urls = entries.map(({ url }) => url);
	const problems: string[] = [];
	if (feed.version !== version) problems.push(`says version ${JSON.stringify(feed.version)}`);
	// A feed may name its files only as they are on the release: an address or a path would send the updater elsewhere.
	if (urls.length !== installers.length || !installers.every((name) => urls.includes(name)))
		problems.push(`lists ${JSON.stringify(urls)} instead of ${installers.join(" and ")}`);
	if (installers[0]?.endsWith(".zip") && urls[0] !== installers[0]) problems.push(`must list ${installers[0]} first`);
	for (const { url, size, sha512 } of entries) {
		if (typeof sha512 !== "string" || !SHA512_IN_BASE64.test(sha512)) problems.push(`has no checksum for ${url}`);
		if (size !== draft.files.find(({ name }) => name === url)?.size)
			problems.push(`gives ${url} ${size} bytes, which is not its size on the release`);
	}
	// Older updaters read these two fields and not the list.
	if (feed.path !== urls[0] || feed.sha512 !== entries[0]?.sha512) problems.push("disagrees with its own first file");
	return problems;
}

export function feedProblems(
	draft: Release,
	version: string,
	feeds: Readonly<Record<string, string>>,
	platforms = PLATFORMS,
): string[] {
	return platforms.flatMap((platform) => {
		const { feed, installers } = filesFor(platform, version);
		const source = feeds[feed];
		if (!source) return [`${feed} could not be downloaded`];
		return problemsInFeed(source, version, installers, draft).map((problem) => `${feed} ${problem}`);
	});
}

const BUILDER_SETTINGS_BEHIND_THE_NAMES: readonly [setting: string, value: unknown][] = [
	["productName", "Lanna"],
	["artifactName", undefined],
	["mac.artifactName", undefined],
	["win.artifactName", "${productName}-${version}-${arch}-setup.${ext}"],
	["linux.artifactName", "${productName}-${version}-${arch}.${ext}"],
	[
		"mac.target",
		[
			{ target: "dmg", arch: ["arm64"] },
			{ target: "zip", arch: ["arm64"] },
		],
	],
	["win.target", [{ target: "nsis", arch: ["x64"] }]],
	[
		"linux.target",
		[
			{ target: "AppImage", arch: ["x64"] },
			{ target: "deb", arch: ["x64"] },
		],
	],
	["publish.0.provider", "github"],
	["publish.0.releaseType", "draft"],
];

export function builderProblems(config: unknown): string[] {
	return BUILDER_SETTINGS_BEHIND_THE_NAMES.flatMap(([setting, value]) => {
		const found = setting.split(".").reduce<unknown>((at, key) => fieldsOf(at)[key], config);
		return isDeepStrictEqual(found, value)
			? []
			: [`electron-builder.yml changed ${setting}; update the names in scripts/verify-release.ts to match`];
	});
}

function readIfThere(file: string): string {
	return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
}

function main(args: readonly string[]): void {
	const [command, releasesFile, second, third] = args.filter((arg) => arg !== "--tag");
	const [folder, tag] = command === "verify" ? [second, third] : [undefined, second];
	if (!releasesFile || !tag || (command !== "select" && !(command === "verify" && folder)))
		throw new Error("Usage: verify-release.ts select|verify <releases.json> [folder of feeds] --tag <tag>");
	const { version } = JSON.parse(fs.readFileSync("package.json", "utf8")) as { version: string };
	if (tag !== `v${version}`) throw new Error(`The tag is ${tag}, but package.json says ${version}.`);
	const draft = findDraft(readReleases(fs.readFileSync(releasesFile, "utf8")), version);
	if (draft.tag !== tag)
		console.error(`Rename the draft from ${draft.tag} to ${tag}, or a later run may start a second one.`);
	if (command === "select" || !folder) {
		console.log(JSON.stringify({ releaseId: draft.id, assets: draft.files }, null, "\t"));
		return;
	}
	const feeds = Object.fromEntries(feedNames(version).map((name) => [name, readIfThere(path.join(folder, name))]));
	const problems = [
		...builderProblems(yaml.load(fs.readFileSync("electron-builder.yml", "utf8"))),
		...fileProblems(draft, version),
		...feedProblems(draft, version, feeds),
	];
	if (problems.length > 0) throw new Error(`Do not publish ${tag}:\n${problems.join("\n")}`);
	console.log(`${tag} is complete: ${draft.files.length} files, and the update feeds match them.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	try {
		main(process.argv.slice(2));
	} catch (error) {
		console.error(error instanceof Error ? error.message : error);
		process.exitCode = 1;
	}
}
