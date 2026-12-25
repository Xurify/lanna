import fs from "node:fs";
import path from "node:path";
import { AUTH_FILE } from "../../config.ts";
import { writeFileAtomic } from "./atomic-file.ts";

const OWNER_ONLY = 0o600;

function readJson(file: string): unknown {
	try {
		return JSON.parse(fs.readFileSync(file, "utf-8"));
	} catch {
		return null;
	}
}

function writeJson(file: string, content: unknown): void {
	writeFileAtomic(file, `${JSON.stringify(content, null, "\t")}\n`, { mode: OWNER_ONLY });
}

function textByName(file: string) {
	const all = (): Record<string, string> => {
		const stored = readJson(file);
		if (stored === null || typeof stored !== "object" || Array.isArray(stored)) return {};
		return Object.fromEntries(
			Object.entries(stored).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
		);
	};
	return {
		all,
		set: (name: string, text: string) => writeJson(file, { ...all(), [name]: text }),
		delete: (name: string) => {
			const { [name]: removed, ...rest } = all();
			if (removed !== undefined) writeJson(file, rest);
		},
	};
}

const beside = (name: string) => path.join(path.dirname(AUTH_FILE), name);
const DISABLED_FILE = beside("auth-disabled.json");

export const savedKeys = textByName(AUTH_FILE);
export const keySaveDates = textByName(beside("auth-saved.json"));

export const disabledKeys = {
	all(): ReadonlySet<string> {
		const stored = readJson(DISABLED_FILE);
		return new Set(Array.isArray(stored) ? stored.filter((name) => typeof name === "string") : []);
	},
	set(name: string, disabled: boolean): void {
		const names = new Set(this.all());
		if (names.has(name) === disabled) return;
		if (disabled) names.add(name);
		else names.delete(name);
		writeJson(DISABLED_FILE, [...names].toSorted());
	},
};
