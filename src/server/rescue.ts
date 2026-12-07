import fs from "node:fs";
import { curriculumFile } from "../../config.ts";
import type { RescueKit } from "../core/rescue.ts";
import { activeLanguage } from "./active-language.ts";

const cache = new Map<string, RescueKit | null>();

/** The language's lines for getting unstuck (curriculum/<language>/rescue.json),
 *  or null when the language has none yet. Read once per process per language. */
export function rescueKit(profile = activeLanguage().id): RescueKit | null {
	const hit = cache.get(profile);
	if (hit !== undefined) return hit;
	let kit: RescueKit | null = null;
	try {
		const raw = JSON.parse(fs.readFileSync(curriculumFile(profile, "rescue.json"), "utf-8")) as RescueKit;
		if (Array.isArray(raw.lines) && raw.lines.length > 0) kit = raw;
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code !== "ENOENT")
			console.warn("[rescue] could not read the kit:", err instanceof Error ? err.message : err);
	}
	cache.set(profile, kit);
	return kit;
}
