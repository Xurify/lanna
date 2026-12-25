import { SETTINGS_FILE } from "../../config.ts";
import { readUserSettings, type UserSettings } from "../core/settings.ts";
import { readJsonCached, writeJsonAtomicCached } from "./file-cache.ts";

export function readSettings(): UserSettings | null {
	const { value } = readJsonCached<UserSettings | null>(
		SETTINGS_FILE,
		(text) => readUserSettings(JSON.parse(text)),
		() => null,
	);
	return structuredClone(value);
}

export function writeSettings(settings: UserSettings): UserSettings {
	const kept = readUserSettings(settings) ?? settings;
	writeJsonAtomicCached(SETTINGS_FILE, JSON.stringify(kept, null, "\t"), structuredClone(kept));
	return kept;
}
