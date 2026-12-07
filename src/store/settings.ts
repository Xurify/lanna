import { SETTINGS_FILE } from "../../config.ts";
import type { SettingsStore } from "../core/ports.ts";
import { sanitizeUserSettings, type UserSettings } from "../core/settings.ts";
import { readJsonCached, writeJsonAtomicCached } from "./file-cache.ts";

function parseSettings(raw: string): UserSettings | null {
	return sanitizeUserSettings(JSON.parse(raw));
}

export function readSettingsSnapshot(): { settings: Readonly<UserSettings> | null; generation: number } {
	const result = readJsonCached<UserSettings | null>(SETTINGS_FILE, parseSettings, () => null);
	return { settings: result.value, generation: result.generation };
}

export function readSettings(): UserSettings | null {
	const cached = readSettingsSnapshot().settings;
	return cached ? structuredClone(cached) : null;
}

export function writeSettings(raw: unknown): UserSettings {
	const settings = sanitizeUserSettings(raw);
	if (!settings) throw new Error("settings record must be a JSON object");
	writeJsonAtomicCached(SETTINGS_FILE, JSON.stringify(settings, null, "\t"), structuredClone(settings));
	return settings;
}

export const settingsStore: SettingsStore = {
	readSettings,
	writeSettings,
};
