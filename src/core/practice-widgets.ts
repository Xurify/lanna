export const PRACTICE_WIDGETS = ["quiz", "order", "match"] as const;
export type PracticeWidget = (typeof PRACTICE_WIDGETS)[number];

export function isPracticeWidget(language: string): language is PracticeWidget {
	return (PRACTICE_WIDGETS as readonly string[]).includes(language);
}

export interface QuizRow {
	sentence: string;
	options: string[];
	answer: number;
	full: string;
}

export interface OrderRow {
	words: string[];
	meaning: string;
}

export interface MatchRow {
	left: string;
	right: string;
}

const isText = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const isTextList = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every(isText);

function rowsOf(source: string): unknown[] | null {
	try {
		const rows = (JSON.parse(source) as { rows?: unknown } | null)?.rows;
		return Array.isArray(rows) && rows.length > 0 ? rows : null;
	} catch {
		return null;
	}
}

function allOrNothing<T>(rows: unknown[] | null, read: (row: Record<string, unknown>) => T | null): T[] | null {
	if (!rows) return null;
	const out: T[] = [];
	for (const row of rows) {
		const parsed = row && typeof row === "object" ? read(row as Record<string, unknown>) : null;
		if (parsed === null) return null;
		out.push(parsed);
	}
	return out;
}

export function parseQuizRows(source: string): QuizRow[] | null {
	return allOrNothing(rowsOf(source), (r) => {
		const { sentence, options, answer, full } = r;
		if (!isText(sentence) || !isText(full) || !isTextList(options)) return null;
		if (!Number.isInteger(answer) || (answer as number) < 0 || (answer as number) >= options.length) return null;
		return { sentence, options, answer: answer as number, full };
	});
}

export function parseOrderRows(source: string): OrderRow[] | null {
	return allOrNothing(rowsOf(source), (r) => {
		const { words, meaning } = r;
		return isTextList(words) && isText(meaning) ? { words, meaning } : null;
	});
}

export function parseMatchRows(source: string): MatchRow[] | null {
	return allOrNothing(rowsOf(source), (r) => {
		const { left, right } = r;
		return isText(left) && isText(right) ? { left, right } : null;
	});
}

function listed(items: readonly string[]): string {
	return items.length === 1 ? items[0]! : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

const isIndex = (v: unknown, size: number): v is number =>
	Number.isInteger(v) && (v as number) >= 0 && (v as number) < size;

export function quizReport(rows: readonly QuizRow[], picks: unknown): string | null {
	if (!Array.isArray(picks) || picks.length !== rows.length) return null;
	if (!picks.every((p, i) => isIndex(p, rows[i]!.options.length))) return null;
	const misses = rows.flatMap((row, i) =>
		picks[i] === row.answer ? [] : [`${row.options[picks[i] as number]} in “${row.sentence}” (it is ${row.full})`],
	);
	if (misses.length === 0) return `I did the drill: all ${rows.length} right. A harder round, please.`;
	return `I did the drill: ${rows.length - misses.length} of ${rows.length} right. I picked ${listed(misses)}. Why?`;
}

export function orderReport(rows: readonly OrderRow[], answers: unknown): string | null {
	if (!Array.isArray(answers) || answers.length !== rows.length || !answers.every((a) => typeof a === "string"))
		return null;
	const misses = rows.flatMap((row, i) => {
		const target = row.words.join(" ");
		return answers[i] === target ? [] : [`“${answers[i]}” for “${row.meaning}” (it is “${target}”)`];
	});
	if (misses.length === 0) return `I did the word-order drill: all ${rows.length} right. A harder round, please.`;
	return `I did the word-order drill: ${rows.length - misses.length} of ${rows.length} right. I wrote ${listed(misses)}. Why?`;
}

export function matchReport(rows: readonly MatchRow[], slips: unknown): string | null {
	if (!Array.isArray(slips)) return null;
	const pairs: [number, number][] = [];
	for (const slip of slips) {
		if (!Array.isArray(slip) || slip.length !== 2) return null;
		const [l, r] = slip as unknown[];
		if (!isIndex(l, rows.length) || !isIndex(r, rows.length) || l === r) return null;
		pairs.push([l, r]);
	}
	const slipped = [...new Set(pairs.map(([l]) => l))];
	if (slipped.length === 0) return `I matched all ${rows.length} pairs first try. A harder set, please.`;
	const misses = slipped.map((l) => {
		const given = pairs.filter(([pl]) => pl === l).map(([, r]) => `“${rows[r]!.right}”`);
		return `${rows[l]!.left} with ${listed(given)} (it is “${rows[l]!.right}”)`;
	});
	return `I matched the pairs: ${rows.length - slipped.length} of ${rows.length} first try. I paired ${listed(misses)}. Why?`;
}

export type DrillChecker = (sentence: string) => string | null;

export interface VettedDrill {
	source: string;
	dropped: string[];
}

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{M}'’-]+/gu) ?? [];

function repeatsAWord(sentence: string): string | null {
	const ws = words(sentence);
	const at = ws.findIndex((w, i) => i > 0 && w === ws[i - 1]);
	return at > 0 ? `“${ws[at]}” twice in a row` : null;
}

function quizProblem(row: QuizRow & Record<string, unknown>, check?: DrillChecker): string | null {
	const keys = row.options.map((o) => o.trim().toLowerCase());
	if (new Set(keys).size !== keys.length) return "two options are the same";
	const at = row.sentence.search(/_{2,}/);
	if (at < 0) return "no ___ blank";
	const around = new Set(words(row.sentence.replace(/_{2,}/, " ")));
	const repeated = words(row.options[row.answer]!).find((w) => around.has(w));
	if (repeated) return `the answer repeats “${repeated}”, which the sentence already has`;
	const filled = row.sentence.replace(/_{2,}/, row.options[row.answer]!);
	return repeatsAWord(filled) ?? (check ? check(filled) : null);
}

function orderProblem(row: OrderRow, check?: DrillChecker): string | null {
	const sentence = row.words.join(" ");
	return repeatsAWord(sentence) ?? (check ? check(sentence) : null);
}

export function vetPracticeDrill(kind: PracticeWidget, source: string, check?: DrillChecker): VettedDrill | null {
	let data: { rows?: unknown[] } & Record<string, unknown>;
	try {
		data = JSON.parse(source);
	} catch {
		return null;
	}
	if (!data || !Array.isArray(data.rows)) return null;
	const dropped: string[] = [];
	const keep = (row: unknown, problem: string | null, label: string) => {
		if (problem) dropped.push(`${label}: ${problem}`);
		return !problem;
	};
	let rows: unknown[];
	if (kind === "quiz") {
		rows = data.rows.filter((row) => {
			const parsed = parseQuizRows(JSON.stringify({ rows: [row] }))?.[0];
			if (!parsed) return keep(row, "not a complete quiz row", "a row");
			return keep(row, quizProblem({ ...(row as Record<string, unknown>), ...parsed }, check), parsed.sentence);
		});
	} else if (kind === "order") {
		rows = data.rows.flatMap((row) => {
			const parsed = parseOrderRows(JSON.stringify({ rows: [row] }))?.[0];
			if (!parsed) return keep(row, "not a complete order row", "a row") ? [row] : [];
			if (!keep(row, orderProblem(parsed, check), parsed.meaning)) return [];
			const own = new Set(parsed.words.map((w) => w.toLowerCase()));
			const extra = (row as { extra?: unknown }).extra;
			const extras = Array.isArray(extra)
				? extra.filter((e) => typeof e === "string" && !own.has(e.toLowerCase()))
				: [];
			return [{ ...(row as Record<string, unknown>), extra: extras }];
		});
	} else {
		const lefts = new Set<string>();
		const rights = new Set<string>();
		rows = data.rows.filter((row) => {
			const parsed = parseMatchRows(JSON.stringify({ rows: [row] }))?.[0];
			if (!parsed) return keep(row, "not a complete pair", "a pair");
			const l = parsed.left.trim().toLowerCase();
			const r = parsed.right.trim().toLowerCase();
			const duplicate = lefts.has(l) || rights.has(r);
			lefts.add(l);
			rights.add(r);
			return keep(row, duplicate ? "an item that appears twice" : null, parsed.left);
		});
	}
	const vetted: Record<string, unknown> = { ...data, rows };
	if (rows.length === 0 && dropped.length > 0)
		vetted.notice = "This drill had mistakes in it, so it is not shown. Ask the tutor for a new one.";
	return { source: JSON.stringify(vetted), dropped };
}

export function practiceReport(kind: PracticeWidget, source: string, payload: unknown): string | null {
	const field = (name: string) =>
		payload && typeof payload === "object" ? (payload as Record<string, unknown>)[name] : undefined;
	if (kind === "quiz") {
		const rows = parseQuizRows(source);
		return rows && quizReport(rows, field("picks"));
	}
	if (kind === "order") {
		const rows = parseOrderRows(source);
		return rows && orderReport(rows, field("answers"));
	}
	const rows = parseMatchRows(source);
	return rows && matchReport(rows, field("slips"));
}
