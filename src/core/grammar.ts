import { allUnits, type UnitId } from "./lesson.ts";
import { perCourse } from "./course.ts";
import { FORM_SLIPS, FORM_SLIP_LABEL, type FormSlip } from "./form-slip.ts";
import type { FirstTally } from "./first-try.ts";

export type AtlasCase = "N" | "G" | "D" | "A" | "L" | "I";
export type AtlasGender = "masc" | "fem" | "neut";

interface AtlasCaseInfo {
	case: AtlasCase;
	slovak: string;
	english: string;
}

export const ATLAS_CASES: AtlasCaseInfo[] = [
	{ case: "N", slovak: "menný", english: "nominative" },
	{ case: "G", slovak: "genitív", english: "genitive" },
	{ case: "D", slovak: "datív", english: "dative" },
	{ case: "A", slovak: "akuzatív", english: "accusative" },
	{ case: "L", slovak: "lokál", english: "locative" },
	{ case: "I", slovak: "inštrumentál", english: "instrumental" },
];

export const ATLAS_GENDERS: Array<{ id: AtlasGender; slovak: string; english: string }> = [
	{ id: "masc", slovak: "mužský", english: "masculine" },
	{ id: "fem", slovak: "ženský", english: "feminine" },
	{ id: "neut", slovak: "stredný", english: "neuter" },
];

const CELL_UNITS: Record<AtlasCase, Partial<Record<AtlasGender, string>>> = {
	N: {},
	G: { masc: "gen", fem: "gen", neut: "gen" },
	D: { masc: "dat", fem: "dat", neut: "dat" },
	A: { masc: "acc-people", fem: "acc-fem" },
	L: { masc: "loc", fem: "loc", neut: "loc" },
	I: { masc: "ins", fem: "ins", neut: "ins" },
};

export interface NoDrill {
	short: string;
	sub: string;
	why: string;
}

const NOMINATIVE: NoDrill = {
	short: "dictionary form",
	sub: "the word does not change",
	why: "The nominative is the case of the subject (Peter číta knihu: Peter is nominative). In the singular its form is the dictionary form, so there is nothing to change and nothing to practice. The plural does have endings (domy, ženy, mestá): that is the lesson More than one. The describing word that goes with it changes with gender (nový dom, nová kniha, nové mesto): that is Describing words.",
};

const NO_DRILL: Partial<Record<AtlasCase, Partial<Record<AtlasGender, NoDrill>>>> = {
	N: { masc: NOMINATIVE, fem: NOMINATIVE, neut: NOMINATIVE },
	A: {
		neut: {
			short: "same as nominative",
			sub: "the word does not change",
			why: "A neuter word as the object keeps its dictionary form, the same as in the nominative: Vidím mesto. So there is nothing to change and nothing to practice.",
		},
	},
};

const NOT_BUILT: NoDrill = { short: "no drill yet", sub: "", why: "There is no drill for this cell yet." };

const unitIds = perCourse(() => new Set<string>(allUnits().map((u) => u.id)));

export function atlasUnit(row: AtlasCase, col: AtlasGender): UnitId | null {
	const id = CELL_UNITS[row][col];
	return id && unitIds().has(id) ? (id as UnitId) : null;
}

export function genderColumn(gender: string | undefined): AtlasGender | null {
	if (gender === "masculine-inanimate" || gender === "masculine-animate") return "masc";
	if (gender === "feminine") return "fem";
	if (gender === "neuter") return "neut";
	return null;
}

export function isAtlasGender(v: unknown): v is AtlasGender {
	return v === "masc" || v === "fem" || v === "neut";
}

export function genderLabel(g: AtlasGender): string {
	if (g === "masc") return "Masculine";
	if (g === "fem") return "Feminine";
	return "Neuter";
}

export function atlasCellOf(unit: string, gender: string | undefined): { row: AtlasCase; col: AtlasGender } | null {
	const col = genderColumn(gender);
	if (!col) return null;
	const row = ATLAS_CASES.find((c) => atlasUnit(c.case, col) === unit)?.case;
	return row ? { row, col } : null;
}

export function caseDrill(unit: string): AtlasCase | null {
	return ATLAS_CASES.find((c) => ATLAS_GENDERS.some((g) => atlasUnit(c.case, g.id) === unit))?.case ?? null;
}

interface AtlasStats {
	byGender?: Partial<Record<AtlasGender, FirstTally>>;
}

export interface AtlasCell {
	row: AtlasCase;
	col: AtlasGender;
	unit: UnitId | null;
	noDrill: NoDrill | null;
	accuracy: number | null;
	reps: number;
	right: number;
	accents: number;
	slips: Partial<Record<FormSlip, number>>;
	spoken: Partial<Record<FormSlip, number>>;
}

export function firstTryScore(tally?: FirstTally) {
	const reps = tally?.reps ?? 0;
	const accents = tally?.accents ?? 0;
	const right = Math.max(0, (tally?.right ?? 0) - accents);
	return { reps, right, accents, accuracy: reps > 0 ? right / reps : null };
}

export function grammarAtlas(units: Readonly<Record<string, AtlasStats | undefined>>): AtlasCell[] {
	const cells: AtlasCell[] = [];
	for (const { case: row } of ATLAS_CASES) {
		for (const { id: col } of ATLAS_GENDERS) {
			const unit = atlasUnit(row, col);
			const tally = unit ? units[unit]?.byGender?.[col] : undefined;
			cells.push({
				row,
				col,
				unit,
				noDrill: unit ? null : (NO_DRILL[row]?.[col] ?? NOT_BUILT),
				...firstTryScore(tally),
				slips: tally?.slips ?? {},
				spoken: tally?.spoken ?? {},
			});
		}
	}
	return cells;
}

export function slipLine(slips: Partial<Record<FormSlip, number>>): string {
	return FORM_SLIPS.filter((s) => (slips[s] ?? 0) > 0)
		.sort((a, b) => (slips[b] ?? 0) - (slips[a] ?? 0))
		.map((s) => `${FORM_SLIP_LABEL[s]} (${slips[s]})`)
		.join(" · ");
}

export function weakestGender(
	byGender?: Partial<Record<AtlasGender, FirstTally>>,
	minReps = 3,
	threshold = 0.7,
): AtlasGender | null {
	if (!byGender) return null;
	const candidates: Array<{ gender: AtlasGender; accuracy: number; reps: number }> = [];
	for (const g of ["masc", "fem", "neut"] as const) {
		const t = byGender[g];
		if (t && t.reps >= minReps) {
			const { accuracy } = firstTryScore(t);
			if (accuracy !== null && accuracy < threshold) candidates.push({ gender: g, accuracy, reps: t.reps });
		}
	}
	if (candidates.length === 0) return null;
	return candidates.sort((a, b) => a.accuracy - b.accuracy || b.reps - a.reps)[0]!.gender;
}

export function weakestAtlasCell(atlas: AtlasCell[], minReps = 3, threshold = 0.7): AtlasCell | null {
	const candidates = atlas.filter((c) => c.unit && c.accuracy !== null && c.reps >= minReps && c.accuracy < threshold);
	if (candidates.length === 0) return null;
	return candidates.sort((a, b) => a.accuracy! - b.accuracy! || b.reps - a.reps)[0]!;
}
