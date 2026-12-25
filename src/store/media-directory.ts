import fs from "node:fs";
import path from "node:path";
import { retryWhileBusy } from "./atomic-file.ts";

function checkMerge(source: string, target: string): void {
	const from = fs.lstatSync(/*turbopackIgnore: true*/ source);
	const to = fs.existsSync(/*turbopackIgnore: true*/ target) ? fs.lstatSync(/*turbopackIgnore: true*/ target) : null;
	if (from.isDirectory() && (!to || to.isDirectory())) {
		for (const name of fs.readdirSync(/*turbopackIgnore: true*/ source))
			checkMerge(path.join(/*turbopackIgnore: true*/ source, name), path.join(/*turbopackIgnore: true*/ target, name));
		return;
	}
	if (from.isFile()) {
		if (!to) return;
		if (
			to.isFile() &&
			fs.readFileSync(/*turbopackIgnore: true*/ source).equals(fs.readFileSync(/*turbopackIgnore: true*/ target))
		)
			return;
	}
	throw new Error(`Cannot migrate media library: resolve conflicting paths "${source}" and "${target}" first.`);
}

function mergeDirectory(source: string, target: string): void {
	fs.mkdirSync(target, { recursive: true });
	for (const name of fs.readdirSync(/*turbopackIgnore: true*/ source)) {
		const from = path.join(/*turbopackIgnore: true*/ source, name);
		const to = path.join(/*turbopackIgnore: true*/ target, name);
		if (!fs.existsSync(/*turbopackIgnore: true*/ to)) retryWhileBusy(() => fs.renameSync(from, to));
		else if (fs.lstatSync(/*turbopackIgnore: true*/ from).isDirectory()) mergeDirectory(from, to);
		else fs.unlinkSync(from);
	}
	retryWhileBusy(() => fs.rmdirSync(source));
}

export function mediaDirectory(profileRoot: string): string {
	const target = path.join(profileRoot, "media");
	const legacy = path.join(profileRoot, "videos");
	if (!fs.existsSync(/*turbopackIgnore: true*/ legacy)) return target;
	if (!fs.existsSync(/*turbopackIgnore: true*/ target)) retryWhileBusy(() => fs.renameSync(legacy, target));
	else {
		checkMerge(legacy, target);
		mergeDirectory(legacy, target);
	}
	return target;
}

export function migrateMediaLibraries(dataRoot: string): string[] {
	const profiles = path.join(dataRoot, "profiles");
	if (!fs.existsSync(/*turbopackIgnore: true*/ profiles)) return [];
	const migrated: string[] = [];
	for (const profile of fs.readdirSync(/*turbopackIgnore: true*/ profiles, { withFileTypes: true })) {
		if (!profile.isDirectory()) continue;
		const root = path.join(/*turbopackIgnore: true*/ profiles, profile.name);
		if (!fs.existsSync(path.join(/*turbopackIgnore: true*/ root, "videos"))) continue;
		mediaDirectory(root);
		migrated.push(profile.name);
	}
	return migrated;
}
