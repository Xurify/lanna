import { buildDeclensionTable, caseReferenceFor } from "./grammar-reference.ts";
import { foldDiacritics, normalizeAnswer } from "./language.ts";
import type { LexiconEntry } from "./review.ts";

interface NamedCell {
	form: string;
	column: string;
	row?: string;
}

const PERSONS = {
	"1st": { singular: "I", plural: "we" },
	"2nd": { singular: "you", plural: "you (plural)" },
	"3rd": { singular: "he / she / it", plural: "they" },
} as const;

const TENSE_NOTE: Readonly<Record<string, string>> = { past: " (past)", future: " (future)" };

const PAST_SUBJECT = { masculine: "he", feminine: "she", neuter: "it", plural: "they" } as const;
const NOUN_COLUMNS = ["singular", "plural"] as const;
const ADJECTIVE_COLUMNS = ["masculine", "feminine", "neuter", "plural"] as const;
const MAX_READINGS = 3;

type NamedEntry = Pick<LexiconEntry, "lemma" | "sk" | "cat" | "pos" | "gender" | "forms" | "formTags" | "declension">;

function taughtCases<Row extends { caseTag: string }>(rows: readonly Row[], languageId: string): readonly Row[] {
	const taught = rows.filter((row) => caseReferenceFor(languageId, row.caseTag));
	return taught.length > 0 ? taught : rows;
}

function namedCells(entry: NamedEntry, languageId: string): NamedCell[] {
	const table = buildDeclensionTable(entry, { languageId });
	const cells: { form: string | null; column: string; row?: string }[] = [];
	if (table.kind === "verb") {
		for (const tense of table.tenses)
			for (const row of tense.rows)
				for (const number of NOUN_COLUMNS)
					cells.push({
						form: row[number],
						column: `${PERSONS[row.person][number]}${TENSE_NOTE[tense.id] ?? ""} form`,
					});
		if (table.pastGendered)
			for (const subject of ADJECTIVE_COLUMNS)
				cells.push({ form: table.pastGendered[subject], column: `${PAST_SUBJECT[subject]} (past) form` });
		if (table.imperative)
			for (const number of NOUN_COLUMNS) cells.push({ form: table.imperative[number], column: `imperative ${number}` });
	} else if (table.kind === "noun") {
		for (const column of NOUN_COLUMNS)
			for (const row of taughtCases(table.rows, languageId))
				cells.push({ form: row[column], column, row: row.english });
	} else if (table.kind === "adjective") {
		for (const column of ADJECTIVE_COLUMNS)
			for (const row of taughtCases(table.rows, languageId))
				cells.push({ form: row[column], column, row: row.english });
	}
	return cells.flatMap(({ form, ...cell }) => (form ? form.split(" / ").map((one) => ({ form: one, ...cell })) : []));
}

export function formNameIn(entry: NamedEntry, word: string, languageId: string, tag = "sk-SK"): string | undefined {
	const typed = normalizeAnswer(word, tag);
	if (!typed) return undefined;
	const cells = namedCells(entry, languageId).map((cell) => ({ ...cell, form: normalizeAnswer(cell.form, tag) }));
	const exact = cells.filter((cell) => cell.form === typed);
	const hits = exact.length ? exact : cells.filter((cell) => foldDiacritics(cell.form) === foldDiacritics(typed));

	const rowsByColumn = new Map<string, string[]>();
	for (const { column, row } of hits) {
		const rows = rowsByColumn.get(column) ?? [];
		if (row && !rows.includes(row)) rows.push(row);
		rowsByColumn.set(column, rows);
	}
	const columnsByRows = new Map<string, string[]>();
	for (const [column, rows] of rowsByColumn) {
		const key = rows.join(" / ");
		columnsByRows.set(key, [...(columnsByRows.get(key) ?? []), column]);
	}
	const readings = [...columnsByRows].flatMap(([rows, columns]) =>
		rows ? [`${rows} ${columns.join(" / ")}`] : columns,
	);
	return readings.length > 0 && readings.length <= MAX_READINGS ? readings.join(" or ") : undefined;
}
