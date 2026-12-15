import * as fs from "node:fs";
import * as path from "node:path";
import { PATHS } from "../../config.ts";
import type { MixupProbe } from "../core/mixups.ts";

const ASPECT_FRAMES_ON = true;

const FILE = path.join(PATHS.curriculum, "slovak", "aspect-frames.json");

const NONE: readonly MixupProbe[] = [];

let cache: readonly MixupProbe[] | null = null;

function isApprovedFrame(x: unknown): x is MixupProbe {
	const r = x as Partial<MixupProbe> | null;
	return (
		!!r &&
		typeof r.slug === "string" &&
		typeof r.sk === "string" &&
		typeof r.type === "string" &&
		typeof r.phrase === "string" &&
		r.src === "frame" &&
		typeof r.approved === "string" &&
		r.approved.trim().length > 0
	);
}

export function parseFrameRows(raw: unknown): MixupProbe[] {
	const rows = (raw as { rows?: unknown } | null)?.rows;
	return Array.isArray(rows) ? rows.filter(isApprovedFrame) : [];
}

export function aspectFrames(): readonly MixupProbe[] {
	if (!ASPECT_FRAMES_ON) return NONE;
	if (cache) return cache;
	let rows: MixupProbe[] = [];
	try {
		rows = parseFrameRows(JSON.parse(fs.readFileSync(FILE, "utf-8")));
	} catch {
		rows = [];
	}
	cache = rows.length ? rows : NONE;
	return cache;
}
