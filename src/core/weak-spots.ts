import type { ChatAnswer } from "./chat-answers.ts";
import { isChatMiss, WEAK_CHAT_MISSES } from "./chat-analysis.ts";
import { unitInfo, allUnits, type UnitId } from "./lesson.ts";

export type WeakSource = "check" | "lesson" | "review" | "chat" | "writing";

export interface WeakSpot {
	since: string;
	source: WeakSource;
	note?: string;
	hits: number;
	misses: number;
	lastAt: string;
}

export type WeakRecord = Record<string, WeakSpot>;

export const WEAK_MEND_REPS = 8;
export const WEAK_MEND_ACCURACY = 0.85;
const WEAK_LESSON_REPS = 6;
const WEAK_LESSON_ACCURACY = 0.85;
export const WEAK_REVIEW_LAPSES = 2;

export const WEAK_FAMILIES: ReadonlyArray<{ id: string; title: string; tagline: string; units: readonly UnitId[] }> = [
	{
		id: "accusative",
		title: "The accusative by noun class",
		tagline: "feminine -a → -u, people +a, things unchanged",
		units: ["acc-fem", "acc-people", "kam-kde"],
	},
	{
		id: "adjectives",
		title: "Adjective endings",
		tagline: "agree with the noun, in every case",
		units: ["adj", "adj-cases"],
	},
	{
		id: "present",
		title: "Present-tense endings",
		tagline: "-ám/-ím, -ujem, -em, and the irregulars",
		units: ["present", "present-ujem", "present-em", "core-verbs"],
	},
];

export function weakFamily(unit: UnitId): (typeof WEAK_FAMILIES)[number] | undefined {
	return WEAK_FAMILIES.find((f) => f.units.includes(unit));
}

const SOURCE_LABEL: Record<WeakSource, string> = {
	check: "from the level check",
	lesson: "from your lessons",
	review: "from review",
	chat: "from your chats",
	writing: "from your writing",
};

function isUnit(id: string): id is UnitId {
	return allUnits().some((u) => u.id === id);
}

export function flagWeak(
	weak: WeakRecord,
	unit: string,
	source: WeakSource,
	note: string | undefined,
	now: Date,
): WeakRecord {
	if (!isUnit(unit)) return weak;
	const at = now.toISOString();
	const prev = weak[unit];
	const clean = note?.trim().replace(/[.\s]+$/u, "") || undefined;
	const spot: WeakSpot = prev
		? {
				...prev,
				lastAt: at,
				...(source === "check"
					? { source, note: clean ?? prev.note, hits: 0, misses: 0 }
					: { note: prev.note ?? clean }),
			}
		: { since: at, source, ...(clean ? { note: clean } : {}), hits: 0, misses: 0, lastAt: at };
	return { ...weak, [unit]: spot };
}

export function clearWeak(weak: WeakRecord, unit: string): WeakRecord {
	if (!(unit in weak)) return weak;
	const { [unit]: _gone, ...rest } = weak;
	return rest;
}

export function tallyWeak(
	weak: WeakRecord,
	unit: string,
	hits: number,
	misses: number,
	now: Date,
): { weak: WeakRecord; mended: boolean } {
	const spot = weak[unit];
	if (!spot) return { weak, mended: false };
	const next: WeakSpot = { ...spot, hits: spot.hits + hits, misses: spot.misses + misses, lastAt: now.toISOString() };
	const reps = next.hits + next.misses;
	if (reps >= WEAK_MEND_REPS && next.hits / reps >= WEAK_MEND_ACCURACY)
		return { weak: clearWeak(weak, unit), mended: true };
	return { weak: { ...weak, [unit]: next }, mended: false };
}

export function noteChatAnswer(weak: WeakRecord, answer: ChatAnswer, recentMisses: number, now: Date): WeakRecord {
	const unit = answer.unit;
	if (!unit || !isUnit(unit)) return weak;
	const miss = isChatMiss(answer);
	const hit = !miss && !answer.hinted;
	let next = weak;
	if (miss || hit) next = tallyWeak(next, unit, hit ? 1 : 0, miss ? 1 : 0, now).weak;
	if (miss && !next[unit] && recentMisses >= WEAK_CHAT_MISSES) {
		const note =
			answer.verdict === "dont_know"
				? `did not know “${answer.expected}” in a chat`
				: `wrote “${answer.given}” for “${answer.expected}” in a chat`;
		next = flagWeak(next, unit, "chat", note, now);
	}
	return next;
}

export function lessonFlagsWeak(reps: number, correct: number): boolean {
	return reps >= WEAK_LESSON_REPS && correct / reps < WEAK_LESSON_ACCURACY;
}

export interface WeakSpotSummary {
	unit: UnitId;
	title: string;
	tagline: string;
	source: WeakSource;
	since: string;
	note?: string;
	hits: number;
	misses: number;
	line: string;
}

export function weakSpotList(weak: WeakRecord | undefined): WeakSpotSummary[] {
	if (!weak) return [];
	const out: WeakSpotSummary[] = [];
	for (const [unit, s] of Object.entries(weak)) {
		if (!isUnit(unit)) continue;
		const info = unitInfo(unit);
		const since = s.hits + s.misses > 0 ? ` · since then ${s.hits}/${s.hits + s.misses} right` : "";
		out.push({
			unit,
			title: info.title,
			tagline: info.tagline,
			source: s.source,
			since: s.since,
			...(s.note ? { note: s.note } : {}),
			hits: s.hits,
			misses: s.misses,
			line: `${SOURCE_LABEL[s.source]}${s.note ? `: ${s.note}` : ""}${since}`,
		});
	}
	const order: Record<WeakSource, number> = { check: 0, chat: 1, writing: 1, review: 1, lesson: 2 };
	return out.sort((a, b) => order[a.source] - order[b.source] || b.misses - a.misses || a.since.localeCompare(b.since));
}

interface WeakSpotGroup {
	id: string;
	title: string;
	tagline: string;
	spots: WeakSpotSummary[];
	unit: UnitId;
	line: string;
}

export function weakSpotGroups(list: readonly WeakSpotSummary[]): WeakSpotGroup[] {
	const out: WeakSpotGroup[] = [];
	const seen = new Set<string>();
	for (const w of list) {
		const fam = weakFamily(w.unit);
		const members = fam ? list.filter((x) => fam.units.includes(x.unit)) : [w];
		if (fam && members.length > 1) {
			if (seen.has(fam.id)) continue;
			seen.add(fam.id);
			out.push({
				id: fam.id,
				title: fam.title,
				tagline: fam.tagline,
				spots: members,
				unit: members[0]!.unit,
				line: members.map((m) => `${m.title}: ${m.line}`).join(" · "),
			});
		} else out.push({ id: w.unit, title: w.title, tagline: w.tagline, spots: [w], unit: w.unit, line: w.line });
	}
	return out;
}

export function weakSpotsLine(list: readonly WeakSpotSummary[]): string | null {
	if (!list.length) return null;
	const parts = weakSpotGroups(list)
		.slice(0, 6)
		.map((g) =>
			g.spots.length > 1
				? `${g.title} (${g.tagline}; ${g.spots.map((m) => `${m.title}: ${m.line}`).join("; ")})`
				: `${g.title} (${g.tagline}; ${g.line})`,
		);
	return `- Weak spots on record: ${parts.join("; ")}. Work these into examples and corrections; a spot is cleared once ${WEAK_MEND_REPS} reps since the flag come back ${Math.round(WEAK_MEND_ACCURACY * 100)}% right.`;
}
