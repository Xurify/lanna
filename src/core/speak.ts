// Corrective feedback helps learners, and prompts work at least as well as recasts (Lyster & Ranta 1997; Lyster & Saito 2010).
// Input alone leaves accuracy gaps (Swain 1985).

import type { Cefr } from "./curriculum.ts";
import { foldDiacritics } from "./language.ts";
import { PRON_GOOD, type PronEngine, type PronScore } from "./pronounce.ts";
import type { StoryUsage } from "./reading.ts";

export interface SpeakScene {
	id: string;
	title: string;
	blurb: string;
	brief: string;
	task: string;
}

export const SPEAK_SCENES: SpeakScene[] = [
	{
		id: "cafe",
		title: "At the café",
		blurb: "Order coffee and cake",
		brief: "a waiter in a small café in the old town; I want to order coffee and something sweet, and ask what's good",
		task: "Order a coffee and something sweet, and ask what is good.",
	},
	{
		id: "way",
		title: "On the street",
		blurb: "Ask a stranger the way to the station",
		brief: "a friendly local in the town center; I am lost and need to get to the main train station",
		task: "You are lost. Find out how to get to the main station.",
	},
	{
		id: "colleague",
		title: "A new colleague",
		blurb: "Meet a new colleague on day one",
		brief: "my new colleague at the office; we meet at the coffee machine on my first day and get to know each other",
		task: "It is your first day. Get to know your new colleague.",
	},
	{
		id: "shop",
		title: "At the market",
		blurb: "Buy vegetables at the market",
		brief: "a stallholder at the market; I want vegetables and fruit for a soup, and to ask about prices",
		task: "Buy what you need for a soup, and ask about prices.",
	},
	{
		id: "doctor",
		title: "At the doctor's",
		blurb: "Explain to a doctor what hurts",
		brief: "a GP at a local clinic; I have a sore throat and a headache since yesterday",
		task: "Tell the doctor what hurts and since when.",
	},
	{
		id: "family",
		title: "Family",
		blurb: "Talk about your family with a new friend",
		brief: "a new friend at a party who asks about my family, where they live and what they do",
		task: "Tell a new friend about your family.",
	},
	{
		id: "station",
		title: "At the station",
		blurb: "Buy a train ticket to the mountains",
		brief:
			"a ticket counter clerk at the main train station; I need a return ticket to a town in the mountains with a seat reservation",
		task: "Buy a return train ticket and ask which platform the train leaves from.",
	},
	{
		id: "restaurant",
		title: "At a restaurant",
		blurb: "Order a traditional dinner",
		brief: "a waiter in a traditional restaurant; I want to try a local dish and a local drink, and pay by card",
		task: "Order a traditional dish and a drink, and pay by card.",
	},
	{
		id: "hotel",
		title: "At the hotel",
		blurb: "Check into a guest house",
		brief:
			"a receptionist at a guest house in the mountains; I have a reservation for two nights, need the wifi and breakfast info",
		task: "Check into your room, ask about breakfast times and the wifi password.",
	},
	{
		id: "news",
		title: "The news",
		blurb: "Talk about the news with a neighbor",
		brief: "my neighbor on the stairs who has just heard the news about a storm; we use vy with each other",
		task: "Find out what happened, react to it, and say where you get your news.",
	},
	{
		id: "flat",
		title: "An apartment to rent",
		blurb: "Call the owner of an apartment, politely",
		brief: "the owner of an apartment to rent, on the phone; I want to see it and ask about the price and my dog",
		task: "Arrange a visit, and ask politely about the price and about keeping a dog.",
	},
	{
		id: "film",
		title: "A film to recommend",
		blurb: "Tell a friend about a film you saw",
		brief: "a friend who asks what I watched over the weekend and wants to know if the film is worth seeing",
		task: "Say what the film is about and what you thought of it, and arrange to see one together.",
	},
];

export interface SpeakSceneEntry extends SpeakScene {
	suggested: boolean;
	why: "chapter" | "goal" | null;
	done: number;
	scripted: boolean;
	last: { at: string; turns: number; corrections: number } | null;
}

export function briefParts(brief: string): { role: string; situation: string } {
	const b = brief.trim().replace(/^(?:you are|you're|you play)\s+/i, "");
	const semi = b.indexOf(";");
	const stop = /\.\s+(?=\p{Lu})/u.exec(b);
	const cut = semi >= 0 && (!stop || semi < stop.index) ? semi : stop ? stop.index : -1;
	const role = (cut >= 0 ? b.slice(0, cut) : b).trim().replace(/\.$/, "");
	const situation =
		cut >= 0
			? b
					.slice(cut + 1)
					.trim()
					.replace(/\.$/, "")
			: "";
	return { role, situation };
}

export function sceneCounterpart(brief: string): string {
	const role = briefParts(brief).role.replace(/^my\s+/i, "your ");
	return role.charAt(0).toLocaleUpperCase() + role.slice(1);
}

export function sceneIn(scene: SpeakScene, override?: Partial<Omit<SpeakScene, "id">>): SpeakScene {
	return override ? { ...scene, ...override } : scene;
}

export function speakScene(id: string): SpeakScene | undefined {
	return SPEAK_SCENES.find((s) => s.id === id);
}

export type SlipKind = "case" | "verb" | "aspect" | "word" | "order" | "spelling" | "other";

const SLIP_KINDS: readonly SlipKind[] = ["case", "verb", "aspect", "word", "order", "spelling", "other"];

export const SLIP_LABEL: Readonly<Record<SlipKind, string>> = {
	case: "case ending",
	verb: "verb ending",
	aspect: "aspect",
	word: "word choice",
	order: "word order",
	spelling: "spelling",
	other: "form",
};

export interface SpeakPrompt {
	yours: string;
	hint: string;
	kind: SlipKind;
}

export interface SpeakTurn {
	role: "tutor" | "learner";
	text: string;
	en?: string;
	prompt?: SpeakPrompt;
	repaired?: boolean;
	via?: "voice" | "typed";
	audio?: string;
	ms?: number;
	pron?: PronScore;
	at: string;
}

export interface SpeakCorrection {
	yours: string;
	right: string;
	rule: string;
	kind: SlipKind;
	lemma?: string;
	slug?: string;
}

export interface SpeakSummary {
	corrections: SpeakCorrection[];
	keep: string[];
	note?: string;
	unreadable?: boolean;
}

export interface SpeakSession {
	id: string;
	lang: string;
	scene: string;
	sceneTitle: string;
	level: Cefr;
	chapter: string;
	startedAt: string;
	endedAt?: string;
	turns: SpeakTurn[];
	summary?: SpeakSummary;
	usage: StoryUsage;
	xp?: number;
	queued?: string[];
	ms?: number;
	pron?: { average: number; lines: number; clear: number; engine: PronEngine };
}

export interface SpeakIndexEntry {
	id: string;
	scene: string;
	sceneTitle: string;
	level: Cefr;
	startedAt: string;
	endedAt?: string;
	turns: number;
	prompts: number;
	repaired: number;
	corrections: number;
	model: string;
	xp?: number;
}

export function speakId(now: Date, scene: string): string {
	const day = now.toISOString().slice(0, 10);
	return `sp-${day}-${scene}-${now.getTime().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 5)}`;
}
export const SPEAK_TURNS = 8;
const SPEAK_TURN_XP = 3;
export const SPEAK_REPAIR_XP = 5;
const SPEAK_BONUS = 10;
const SPEAK_XP_TURNS_CAP = 10;

export const SPEAK_CLEAR_XP = 2;

export function speakXp(learnerTurns: number, repaired: number, clear = 0): number {
	if (learnerTurns === 0) return 0;
	return (
		Math.min(learnerTurns, SPEAK_XP_TURNS_CAP) * SPEAK_TURN_XP +
		repaired * SPEAK_REPAIR_XP +
		Math.min(clear, SPEAK_XP_TURNS_CAP) * SPEAK_CLEAR_XP +
		SPEAK_BONUS
	);
}

export function speakCounts(turns: readonly SpeakTurn[]): {
	learner: number;
	prompts: number;
	repaired: number;
	spoken: number;
	clear: number;
} {
	let learner = 0;
	let prompts = 0;
	let repaired = 0;
	let spoken = 0;
	let clear = 0;
	for (const t of turns) {
		if (t.role === "learner") {
			learner++;
			if (t.pron) {
				spoken++;
				if (t.pron.overall >= PRON_GOOD) clear++;
			}
		} else {
			if (t.prompt) prompts++;
			if (t.repaired) repaired++;
		}
	}
	return { learner, prompts, repaired, spoken, clear };
}

export interface TutorReply {
	sk: string;
	en: string;
	prompt?: SpeakPrompt;
	repaired?: boolean;
	end?: boolean;
}

function unfence(text: string): string {
	const t = text.trim();
	const m = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(t);
	return m ? m[1]! : t;
}

function firstObject(text: string): unknown {
	const t = unfence(text);
	try {
		return JSON.parse(t);
	} catch {}
	const start = t.indexOf("{");
	const end = t.lastIndexOf("}");
	if (start >= 0 && end > start) {
		try {
			return JSON.parse(t.slice(start, end + 1));
		} catch {
			return null;
		}
	}
	return null;
}

const str = (v: unknown, max = 600) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

function slipKind(v: unknown): SlipKind {
	return typeof v === "string" && (SLIP_KINDS as readonly string[]).includes(v) ? (v as SlipKind) : "other";
}

function promptOf(v: unknown): SpeakPrompt | undefined {
	if (!v || typeof v !== "object") return undefined;
	const o = v as Record<string, unknown>;
	const hint = str(o.hint, 160);
	const yours = str(o.yours, 200);
	if (!hint || !yours) return undefined;
	return { yours, hint, kind: slipKind(o.kind) };
}

export function parseTutorReply(text: string): TutorReply {
	const o = firstObject(text);
	if (!o || typeof o !== "object") {
		const plain = text.trim().replace(/^```[a-z]*\s*|\s*```$/g, "");
		return { sk: plain.slice(0, 600), en: "" };
	}
	const r = o as Record<string, unknown>;
	const sk = str(r.sk ?? r.text ?? r.reply);
	const reply: TutorReply = { sk: sk || str(text), en: str(r.en ?? r.translation) };
	const prompt = promptOf(r.prompt);
	if (prompt) reply.prompt = prompt;
	if (r.repaired === true) reply.repaired = true;
	if (r.end === true) reply.end = true;
	return reply;
}

export function parseSummary(text: string): SpeakSummary {
	const o = firstObject(text);
	const out: SpeakSummary = { corrections: [], keep: [] };
	if (!o || typeof o !== "object") return { ...out, unreadable: true };
	const r = o as Record<string, unknown>;
	if (Array.isArray(r.corrections)) {
		for (const c of r.corrections) {
			if (out.corrections.length >= 3) break;
			if (!c || typeof c !== "object") continue;
			const x = c as Record<string, unknown>;
			const yours = str(x.yours, 200);
			const right = str(x.right, 200);
			if (!yours || !right) continue;
			const lemma = str(x.lemma, 60);
			out.corrections.push({
				yours,
				right,
				rule: str(x.rule, 200),
				kind: slipKind(x.kind),
				...(lemma ? { lemma } : {}),
			});
		}
	}
	if (Array.isArray(r.keep))
		out.keep = r.keep
			.map((k) => str(k, 200))
			.filter(Boolean)
			.slice(0, 3);
	const note = str(r.note, 300);
	if (note) out.note = note;
	return out;
}

export function foldedWords(text: string, tag = "sk-SK"): string[] {
	return foldDiacritics(text.toLocaleLowerCase(tag))
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean);
}

interface WordMatch {
	score: number;
	missing: string[];
	extra: string[];
}

export function wordMatch(expected: string, heard: string): WordMatch {
	const want = foldedWords(expected);
	const got = foldedWords(heard);
	if (want.length === 0) return { score: 1, missing: [], extra: got };
	const pool = new Map<string, number>();
	for (const w of got) pool.set(w, (pool.get(w) ?? 0) + 1);
	let hit = 0;
	const missing: string[] = [];
	for (const w of want) {
		const n = pool.get(w) ?? 0;
		if (n > 0) {
			hit++;
			pool.set(w, n - 1);
		} else missing.push(w);
	}
	const extra = [...pool.entries()].flatMap(([w, n]) => Array.from({ length: n }, () => w));
	return { score: hit / want.length, missing, extra };
}
