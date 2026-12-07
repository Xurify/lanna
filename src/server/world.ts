import fs from "node:fs";
import { processWide } from "../core/process-wide.ts";
import { activeProfile, curriculumFile } from "../../config.ts";

export interface WorldPerson {
	id: string;
	name: string;
	gender: "f" | "m";
	age: "child" | "young" | "adult" | "old";
	role: string;
}

export interface WorldPlace {
	id: string;
	name: string;
	note: string;
}

export interface World {
	series: string;
	language?: string;
	version?: number;
	city?: string;
	logline?: string;
	settings?: Partial<Record<string, string[]>>;
	scenes?: Partial<Record<string, { title?: string; blurb?: string; brief?: string; task?: string }>>;
	cast: WorldPerson[];
	places: WorldPlace[];
	beats: Record<string, string>;
}

const cache = processWide("world", () => new Map<string, World | null>());

function worldPath(profile: string = activeProfile()): string {
	return curriculumFile(profile, "world.json");
}

export function loadWorld(profile: string = activeProfile()): World | null {
	if (cache.has(profile)) return cache.get(profile)!;
	let world: World | null = null;
	try {
		world = JSON.parse(fs.readFileSync(worldPath(profile), "utf-8")) as World;
	} catch {
		world = null;
	}
	cache.set(profile, world);
	return world;
}
