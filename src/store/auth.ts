import fs from "node:fs";
import path from "node:path";
import { AUTH_FILE } from "../../config.ts";
import type { AuthStore } from "../core/ports.ts";
import { writeFileAtomic } from "./atomic-file.ts";

function readMap(): Record<string, string> {
	try {
		const raw = JSON.parse(fs.readFileSync(AUTH_FILE, "utf-8"));
		if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
		return Object.fromEntries(Object.entries(raw).filter(([, v]) => typeof v === "string") as [string, string][]);
	} catch {
		return {};
	}
}

function writeJson(file: string, map: Record<string, string>): void {
	writeFileAtomic(file, `${JSON.stringify(map, null, "\t")}\n`, { mode: 0o600 });
}

function writeMap(map: Record<string, string>): void {
	writeJson(AUTH_FILE, map);
}

const SAVED_FILE = path.join(path.dirname(AUTH_FILE), "auth-saved.json");

function readSaved(): Record<string, string> {
	try {
		const raw = JSON.parse(fs.readFileSync(SAVED_FILE, "utf-8"));
		if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
		return Object.fromEntries(Object.entries(raw).filter(([, v]) => typeof v === "string") as [string, string][]);
	} catch {
		return {};
	}
}

export const authKeySavedAt = {
	all(): Record<string, string> {
		return readSaved();
	},
	set(name: string, iso: string): void {
		const map = readSaved();
		map[name] = iso;
		writeJson(SAVED_FILE, map);
	},
	delete(name: string): void {
		const map = readSaved();
		if (!(name in map)) return;
		delete map[name];
		writeJson(SAVED_FILE, map);
	},
};

export const authStore: AuthStore = {
	authVars() {
		return readMap();
	},
	setAuthVar(name, value) {
		const map = readMap();
		map[name] = value;
		writeMap(map);
	},
	deleteAuthVar(name) {
		const map = readMap();
		if (!(name in map)) return;
		delete map[name];
		writeMap(map);
	},
};

const DISABLED_FILE = path.join(path.dirname(AUTH_FILE), "auth-disabled.json");

function readDisabled(): string[] {
	try {
		const raw = JSON.parse(fs.readFileSync(DISABLED_FILE, "utf-8"));
		return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];
	} catch {
		return [];
	}
}

export const authKeyDisabled = {
	all(): ReadonlySet<string> {
		return new Set(readDisabled());
	},
	has(name: string): boolean {
		return readDisabled().includes(name);
	},
	set(name: string, disabled: boolean): void {
		const names = new Set(readDisabled());
		if (names.has(name) === disabled) return;
		if (disabled) names.add(name);
		else names.delete(name);
		writeFileAtomic(DISABLED_FILE, `${JSON.stringify([...names].sort(), null, "\t")}\n`);
	},
};
