import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import type { SavedPhrase } from "../core/saved-phrases.ts";
import { readJsonCached, writeJsonAtomicCached } from "./file-cache.ts";

const PHRASES_FILE = () => path.join(PATHS.saved, "phrases.json");
const FAVORITES_FILE = () => path.join(PATHS.saved, "favorites.json");

const DEFAULT_SEEDS: Omit<SavedPhrase, "id" | "savedAt">[] = [
	{
		text: "Kúp, prosím, mlieko a chlieb.",
		translation: "Please buy milk and bread.",
		source: "lesson",
		context: "Potraviny (Groceries)",
		tags: ["daily", "food"],
	},
	{
		text: "Dobrý deň, jeden spiatočný lístok do Popradu, prosím.",
		translation: "Hello, one return ticket to Poprad, please.",
		source: "speak",
		context: "Na stanici (At the station)",
		tags: ["travel", "train"],
	},
	{
		text: "Dáme si bryndzové halušky a pohár žinčice.",
		translation: "We will have bryndza gnocchi and a glass of sheep whey.",
		source: "speak",
		context: "V kolibe (Mountain restaurant)",
		tags: ["culture", "traditional"],
	},
	{
		text: "Popradské pleso je nádherné horské jazero vo Vysokých Tatrách.",
		translation: "Popradské pleso is a beautiful mountain lake in the High Tatras.",
		source: "story",
		context: "Príbeh: Popradské pleso",
		tags: ["nature", "tatras"],
	},
	{
		text: "Máte voľnú izbu na dve noci?",
		translation: "Do you have a free room for two nights?",
		source: "speak",
		context: "V hoteli (At the hotel)",
		tags: ["travel", "hotel"],
	},
];

function writeJson<T>(filePath: string, value: T): void {
	writeJsonAtomicCached(filePath, JSON.stringify(value, null, "\t"), structuredClone(value));
}

export const savedPhraseStore = {
	readPhrasesSnapshot(): { phrases: readonly SavedPhrase[]; generation: number } {
		const file = PHRASES_FILE();
		const cached = readJsonCached<SavedPhrase[]>(
			file,
			(raw) => JSON.parse(raw) as SavedPhrase[],
			() => [],
		);
		if (cached.exists) return { phrases: cached.value, generation: cached.generation };
		if (!fs.existsSync(file)) {
			const now = new Date().toISOString();
			const seeded: SavedPhrase[] = DEFAULT_SEEDS.map((seed, index) => ({
				id: `sp_${Date.now() - (DEFAULT_SEEDS.length - index) * 3600000}_${index}`,
				...seed,
				savedAt: now,
			}));
			const generation = writeJsonAtomicCached(file, JSON.stringify(seeded, null, "\t"), seeded);
			return { phrases: seeded, generation };
		}
		return { phrases: cached.value, generation: cached.generation };
	},

	readPhrases(): SavedPhrase[] {
		return structuredClone(this.readPhrasesSnapshot().phrases) as SavedPhrase[];
	},

	savePhrase(input: {
		text: string;
		translation: string;
		source: SavedPhrase["source"];
		context?: string;
		tags?: string[];
		notes?: string;
	}): SavedPhrase {
		const phrases = this.readPhrases();
		const normalized = input.text.trim();
		const existing = phrases.find((phrase) => phrase.text.trim().toLowerCase() === normalized.toLowerCase());
		if (existing) return existing;

		const id = `sp_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
		const entry: SavedPhrase = {
			id,
			text: normalized,
			translation: input.translation.trim(),
			source: input.source,
			context: input.context?.trim(),
			savedAt: new Date().toISOString(),
			tags: input.tags,
			notes: input.notes,
		};

		phrases.unshift(entry);
		writeJson(PHRASES_FILE(), phrases);
		return entry;
	},

	removePhrase(id: string): boolean {
		const phrases = this.readPhrases();
		const next = phrases.filter((phrase) => phrase.id !== id);
		if (next.length === phrases.length) return false;
		writeJson(PHRASES_FILE(), next);
		return true;
	},

	removeByText(text: string): boolean {
		const phrases = this.readPhrases();
		const normalized = text.trim().toLowerCase();
		const next = phrases.filter((phrase) => phrase.text.trim().toLowerCase() !== normalized);
		if (next.length === phrases.length) return false;
		writeJson(PHRASES_FILE(), next);
		return true;
	},

	isSaved(text: string): boolean {
		const normalized = text.trim().toLowerCase();
		return this.readPhrasesSnapshot().phrases.some((phrase) => phrase.text.trim().toLowerCase() === normalized);
	},

	readFavoritesSnapshot(): { favorites: readonly string[]; set: ReadonlySet<string>; generation: number } {
		const result = readJsonCached<{ list: string[]; set: Set<string> }>(
			FAVORITES_FILE(),
			(raw) => {
				const list = JSON.parse(raw) as string[];
				return { list, set: new Set(list) };
			},
			() => ({ list: [], set: new Set<string>() }),
		);
		return { favorites: result.value.list, set: result.value.set, generation: result.generation };
	},

	readFavorites(): string[] {
		return [...this.readFavoritesSnapshot().favorites];
	},

	isFavorite(slug: string): boolean {
		return this.readFavoritesSnapshot().set.has(slug.trim());
	},

	toggleFavorite(slug: string): boolean {
		const trimmed = slug.trim();
		const favorites = this.readFavorites();
		const index = favorites.indexOf(trimmed);
		let next: string[];
		let isFavorite: boolean;
		if (index >= 0) {
			next = favorites.filter((item) => item !== trimmed);
			isFavorite = false;
		} else {
			next = [trimmed, ...favorites];
			isFavorite = true;
		}
		writeJsonAtomicCached(FAVORITES_FILE(), JSON.stringify(next, null, "\t"), { list: next, set: new Set(next) });
		return isFavorite;
	},

	setFavorite(slug: string, favorite: boolean): void {
		const trimmed = slug.trim();
		const favorites = this.readFavorites();
		const exists = favorites.includes(trimmed);
		if (favorite && !exists) {
			const next = [trimmed, ...favorites];
			writeJsonAtomicCached(FAVORITES_FILE(), JSON.stringify(next, null, "\t"), { list: next, set: new Set(next) });
		} else if (!favorite && exists) {
			const next = favorites.filter((item) => item !== trimmed);
			writeJsonAtomicCached(FAVORITES_FILE(), JSON.stringify(next, null, "\t"), { list: next, set: new Set(next) });
		}
	},
};
