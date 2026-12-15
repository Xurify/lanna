// ElevenLabs' multilingual models can read Slovak with any of their multilingual voices.
// Edge has one Slovak voice per gender.

import { createHash } from "node:crypto";
import type { StoryCharacter } from "../core/reading.ts";
import { keyValue } from "./keys.ts";

interface VoiceInfo {
	id: string;
	label: string;
	gender: "f" | "m";
	age: "child" | "young" | "adult" | "old";
}

export const NARRATOR_VOICE = "YJsJ2Mt3VRr0gCiTY6DA";

// ElevenLabs lists its default premade voices at /v1/voices; the Rachel, Josh and Elli set was retired and answers 404 (checked 2026-11-17).
export const VOICE_PALETTE: readonly VoiceInfo[] = [
	{ id: "cgSgspJ2msm6clMCkdW9", label: "Jessica", gender: "f", age: "young" },
	{ id: "FGY2WhTYpPnrIDTdsKH5", label: "Laura", gender: "f", age: "young" },
	{ id: "hpp4J3VqNfWAUOO0d1Us", label: "Bella", gender: "f", age: "adult" },
	{ id: "Xb7hH8MSUJpSbSDYk0k2", label: "Alice", gender: "f", age: "adult" },
	{ id: "pFZP5JQG7iQjIQuC4Bku", label: "Lily", gender: "f", age: "adult" },
	{ id: "EXAVITQu4vr4xnSDxMaL", label: "Sarah", gender: "f", age: "old" },
	{ id: "XrExE9yKIg1WjnnlVkGX", label: "Matilda", gender: "f", age: "old" },
	{ id: "TX3LPaxmHKxFdv7VOQHJ", label: "Liam", gender: "m", age: "young" },
	{ id: "bIHbv24MWmeRgasZH58o", label: "Will", gender: "m", age: "young" },
	{ id: "pNInz6obpgDQGcFmaJgB", label: "Adam", gender: "m", age: "adult" },
	{ id: "iP95p4xoKVk53GoZ742B", label: "Chris", gender: "m", age: "adult" },
	{ id: "cjVigY5qzO86Huf0OWal", label: "Eric", gender: "m", age: "adult" },
	{ id: "onwK4e9ZLuTAKqWW03F9", label: "Daniel", gender: "m", age: "adult" },
	{ id: "pqHfZKP75CvOlQylNhV4", label: "Bill", gender: "m", age: "old" },
	{ id: "JBFqnCBsd6RMkjVDRZzb", label: "George", gender: "m", age: "old" },
	{ id: "SOYHLrjzK2X1ezoPC6cr", label: "Harry", gender: "m", age: "child" },
];

let listed: { at: number; ids: Set<string> | null } | null = null;

export async function availableVoiceIds(): Promise<Set<string> | null> {
	if (listed && Date.now() - listed.at < 3_600_000) return listed.ids;
	const key = keyValue("ELEVENLABS_API_KEY");
	if (!key) return null;
	try {
		const res = await fetch("https://api.elevenlabs.io/v1/voices", {
			headers: { "xi-api-key": key },
			signal: AbortSignal.timeout(8_000),
		});
		if (!res.ok) throw new Error(String(res.status));
		const body = (await res.json()) as { voices?: Array<{ voice_id?: string }> };
		const ids = new Set((body.voices ?? []).map((v) => v.voice_id).filter((v): v is string => !!v));
		listed = { at: Date.now(), ids };
		return ids;
	} catch {
		listed = { at: Date.now(), ids: null };
		return null;
	}
}

function hashOf(name: string): number {
	return createHash("sha1").update(name.normalize("NFC").toLocaleLowerCase()).digest().readUInt32BE(0);
}

export function assignVoices(
	cast: readonly StoryCharacter[],
	available: ReadonlySet<string> | null = null,
): StoryCharacter[] {
	const palette = available ? VOICE_PALETTE.filter((v) => available.has(v.id)) : [...VOICE_PALETTE];
	const used = new Set<string>();
	return cast.map((c) => {
		const same = palette.filter((v) => v.gender === c.gender && v.age === c.age && !used.has(v.id));
		const gender = palette.filter((v) => v.gender === c.gender && !used.has(v.id));
		const any = palette.filter((v) => !used.has(v.id));
		const pool = same.length ? same : gender.length ? gender : any;
		if (pool.length === 0) return { ...c, voice: NARRATOR_VOICE };
		const pick = pool[hashOf(c.name) % pool.length]!;
		used.add(pick.id);
		return { ...c, voice: pick.id };
	});
}
