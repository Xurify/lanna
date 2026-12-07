import { allUnits, classifyAll, type RepVerdict, type UnitId } from "./lesson.ts";
import { formCaseCell } from "./course.ts";
import { formSlip, isFormOf, knownForms, type FormSlip } from "./form-slip.ts";
import { atlasCellOf, caseDrill, type AtlasCase, type AtlasGender } from "./grammar.ts";
import { foldDiacritics } from "./language.ts";
import { entryLemma, type LexiconEntry } from "./review.ts";

export interface FirstAnswer {
	given: string;
	verdict: RepVerdict;
	peeked?: boolean;
}

export interface FirstTally {
	reps: number;
	right: number;
	accents: number;
	slips: Partial<Record<FormSlip, number>>;
	spoken?: Partial<Record<FormSlip, number>>;
}

export function emptyTally(): FirstTally {
	return { reps: 0, right: 0, accents: 0, slips: {} };
}

export function addFirstTry(t: FirstTally, verdict: RepVerdict, slip?: FormSlip): FirstTally {
	if (verdict === "wrong") {
		const key: FormSlip = slip ?? "other";
		return { ...t, reps: t.reps + 1, slips: { ...t.slips, [key]: (t.slips[key] ?? 0) + 1 } };
	}
	return { ...t, reps: t.reps + 1, right: t.right + 1, accents: t.accents + (verdict === "accents" ? 1 : 0) };
}

export function addSpokenSlip(t: FirstTally, slip: FormSlip): FirstTally {
	const spoken = t.spoken ?? {};
	return { ...t, spoken: { ...spoken, [slip]: (spoken[slip] ?? 0) + 1 } };
}

export function firstTryAccuracy(t: FirstTally | undefined): number | null {
	return t && t.reps > 0 ? t.right / t.reps : null;
}

export function countsAsFirstTry(rep: { kind: string; again?: boolean; first?: FirstAnswer }): boolean {
	return (
		!!rep.first && rep.kind !== "meaning" && rep.kind !== "build" && rep.again !== true && rep.first.peeked !== true
	);
}

export type FirstTryCell = { row: AtlasCase; col: AtlasGender } | null;

export interface FirstTryStats {
	first?: FirstTally;
	byGender?: Partial<Record<AtlasGender, FirstTally>>;
	byForm?: Record<string, FirstTally>;
}

interface FirstTryRep {
	kind: string;
	unit: string;
	again?: boolean;
	first?: FirstAnswer;
	answer: string;
	entry: LexiconEntry;
}

export interface FirstTryCount {
	unit: string;
	cell: FirstTryCell;
	form?: string;
	verdict: RepVerdict;
	slip?: FormSlip;
}

export function firstTryOf(rep: FirstTryRep, tag = "sk-SK"): FirstTryCount | null {
	if (!rep.first || !countsAsFirstTry(rep)) return null;
	const { given, verdict } = rep.first;
	const slip =
		verdict === "wrong"
			? formSlip({ answer: rep.answer, lemma: entryLemma(rep.entry), given, forms: knownForms(rep.entry) }, tag)
			: undefined;
	const match = allUnits().find((u) => u.id === rep.unit)?.match;
	const form = match ? formCaseCell({ kind: "grammar", ...match }, rep.entry, rep.answer, tag) : null;
	return {
		unit: rep.unit,
		cell: atlasCellOf(rep.unit, rep.entry.gender),
		verdict,
		...(form ? { form } : {}),
		...(slip ? { slip } : {}),
	};
}

function bump<T extends FirstTryStats>(
	s: T,
	cell: FirstTryCell,
	step: (t: FirstTally) => FirstTally,
	form?: string,
): T {
	let out: T = { ...s, first: step(s.first ?? emptyTally()) };
	if (cell) out = { ...out, byGender: { ...s.byGender, [cell.col]: step(s.byGender?.[cell.col] ?? emptyTally()) } };
	if (form) out = { ...out, byForm: { ...s.byForm, [form]: step(s.byForm?.[form] ?? emptyTally()) } };
	return out;
}

export function recordFirstTry<T extends FirstTryStats>(s: T, t: FirstTryCount): T {
	return bump(s, t.cell, (x) => addFirstTry(x, t.verdict, t.slip), t.form);
}

export function recordSpokenSlip<T extends FirstTryStats>(s: T, cell: FirstTryCell, slip: FormSlip): T {
	return bump(s, cell, (x) => addSpokenSlip(x, slip));
}

interface SpokenSlip {
	drill: UnitId;
	slip: FormSlip;
}

export function spokenSlip(entry: LexiconEntry, said: string, right: string, tag = "sk-SK"): SpokenSlip | undefined {
	const heard = [...said.matchAll(/\p{L}+/gu)].map((m) => m[0].toLocaleLowerCase(tag));
	const forms = knownForms(entry);
	const hit = [...right.matchAll(/\p{L}+/gu)].find(
		(m) => !heard.includes(m[0].toLocaleLowerCase(tag)) && isFormOf(m[0], entryLemma(entry), forms, tag),
	);
	if (!hit || hit.index === undefined) return undefined;
	const answer = hit[0];
	const drill = classifyAll(entry, { sk: right, cloze: { answer, at: hit.index } }).find((u) => caseDrill(u) !== null);
	if (!drill) return undefined;
	const key = answer.toLocaleLowerCase(tag);
	const given = heard.reduce((best, w) => (sharedPrefix(w, key) > sharedPrefix(best, key) ? w : best), heard[0] ?? "");
	const slip = formSlip({ answer, lemma: entryLemma(entry), given, forms }, tag);
	return slip ? { drill, slip } : undefined;
}

function sharedPrefix(a: string, b: string): number {
	const fa = foldDiacritics(a);
	const fb = foldDiacritics(b);
	let i = 0;
	while (i < fa.length && i < fb.length && fa[i] === fb[i]) i++;
	return i;
}
