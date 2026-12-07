// Shadowing timing: a model of about two seconds, then a 600 to 800 ms pause for the learner to answer (Kjellin).
// Kjellin warns against drilling look-alike pairs once they are automated.

import soundsJson from "../../curriculum/slovak/sounds.json";
import { LANGUAGE_IDS, type LanguageId } from "./language.ts";
import { PRON_CLEAR } from "./pronounce.ts";

export interface SoundTwin {
	slug: string;
	sk: string;
	en: string;
}

export interface SoundDef {
	id: string;
	chapter: string;
	title: string;
	rule: string;
	bridge: string;
	twins: [SoundTwin, SoundTwin];
	lines: string[];
}

export const SHADOW_GAP_MS = 700;
export const SHADOW_MAX_MS = 6_000;
export const SHADOW_TRIES = 3;
export const LISTEN_ITEMS = 4;
export const SHADOW_MAX_WORDS = 6;

const SOUNDS_BY_LANGUAGE: Partial<Record<LanguageId, SoundDef[]>> = {
	slovak: (soundsJson as unknown as { sounds: SoundDef[] }).sounds,
};

export function getSoundsForLanguage(lang: string = "slovak"): SoundDef[] {
	const known = LANGUAGE_IDS.find((id) => id === lang);
	return known ? (SOUNDS_BY_LANGUAGE[known] ?? []) : [];
}

export function getSound(lang: string, id: string): SoundDef | undefined {
	return getSoundsForLanguage(lang).find((s) => s.id === id);
}

export function soundDistance(a: string, b: string): number {
	const x = [...a.toLocaleLowerCase("sk-SK")];
	const y = [...b.toLocaleLowerCase("sk-SK")];
	let prev: number[] = Array.from({ length: y.length + 1 }, (_, j) => j);
	for (let i = 1; i <= x.length; i++) {
		const cur: number[] = [i];
		for (let j = 1; j <= y.length; j++) {
			const sub = (prev[j - 1] ?? 0) + (x[i - 1] === y[j - 1] ? 0 : 1);
			cur[j] = Math.min((prev[j] ?? 0) + 1, (cur[j - 1] ?? 0) + 1, sub);
		}
		prev = cur;
	}
	return prev[y.length] ?? 0;
}

export function twinIn(line: string, def: SoundDef): SoundTwin | null {
	const low = line.toLocaleLowerCase("sk-SK");
	const hits = def.twins.filter((t) => low.includes(t.sk.toLocaleLowerCase("sk-SK")));
	return hits.length === 1 ? (hits[0] ?? null) : null;
}

export function checkSound(def: SoundDef, examplesOf: (slug: string) => readonly string[] | undefined): string[] {
	const reasons: string[] = [];
	const [first, second] = def.twins;
	if (def.twins.length !== 2) reasons.push("needs exactly two twins");
	else if (soundDistance(first.sk, second.sk) !== 1)
		reasons.push(`${first.sk} and ${second.sk} do not differ in exactly one sound`);
	for (const t of def.twins) {
		if (examplesOf(t.slug) === undefined) reasons.push(`${t.slug} is not in the lexicon`);
	}
	if (def.lines.length < 2) reasons.push("needs at least two shadow lines");
	for (const line of def.lines) {
		const twin = twinIn(line, def);
		if (!twin) {
			reasons.push(`"${line}" does not hold exactly one of the twins`);
			continue;
		}
		if (line.split(/\s+/).length > SHADOW_MAX_WORDS) reasons.push(`"${line}" is longer than ${SHADOW_MAX_WORDS} words`);
		const verified = examplesOf(twin.slug);
		if (verified && !verified.includes(line)) reasons.push(`"${line}" is not a verified example of ${twin.slug}`);
	}
	return reasons;
}

export function listenOrder(def: SoundDef, rand: () => number = Math.random): string[] {
	const words: string[] = [];
	for (let i = 0; i < LISTEN_ITEMS; i++) words.push(i % 2 === 0 ? def.twins[0].sk : def.twins[1].sk);
	for (let i = words.length - 1; i > 0; i--) {
		const j = Math.floor(rand() * (i + 1));
		const held = words[i] ?? "";
		words[i] = words[j] ?? "";
		words[j] = held;
	}
	return words;
}

export function shadowVerdict(overall: number): "clear" | "again" {
	return overall >= PRON_CLEAR ? "clear" : "again";
}
