import {
	ASPECT_FAMILY_ID,
	familyExplainFor,
	MIXUP_FAMILIES,
	mixupKey,
	parallelForm,
	type MixupFamily,
	type MixupProbe,
} from "./mixups.ts";
import {
	buildPairsLesson,
	rng,
	shuffle,
	type AspectSide,
	type AspectSketch,
	type LessonItem,
	type LessonPlan,
	type LessonTask,
	type PairExtras,
	type UnitId,
} from "./lesson.ts";
import { chapterPairs, pairMembers, twinSentences, type PairDef, type PairSentence } from "./pairs.ts";
import { entryLemma, exampleText, type LexiconEntry } from "./review.ts";

const CELL_ROWS = ["imperfective", "perfective"];
const CELL_COLS = ["past", "present", "future"];
const PERFECTIVE_PRESENT_NOTE = "present form = future meaning";
const PERFECTIVE_FUTURE_NOTE = "perfective future: no such form";

export const STOPWORDS: ReadonlySet<string> = new Set([
	"a",
	"i",
	"o",
	"u",
	"v",
	"vo",
	"s",
	"so",
	"z",
	"zo",
	"na",
	"do",
	"od",
	"po",
	"za",
	"pre",
	"pri",
	"pod",
	"nad",
	"bez",
	"k",
	"ku",
	"o",
	"ani",
	"aj",
	"ale",
	"že",
	"aby",
	"ak",
	"ako",
	"lebo",
	"keď",
	"tak",
	"len",
	"tiež",
	"ešte",
	"už",
	"veľmi",
	"tu",
	"tam",
	"ten",
	"tá",
	"to",
	"toto",
	"ach",
	"čo",
	"sa",
	"si",
	"som",
	"sme",
	"ste",
	"je",
	"sú",
	"bol",
	"bola",
	"boli",
	"mi",
	"ti",
	"mu",
	"ho",
	"ju",
	"ich",
	"im",
	"ma",
	"nás",
	"vás",
	"ťa",
]);

const aspectFamily = (): MixupFamily | undefined => MIXUP_FAMILIES.find((f) => f.id === ASPECT_FAMILY_ID);

const isPastMasc = (form: string) => /l$/iu.test(form.trim());

const verified = (e: LexiconEntry, accepted: ReadonlySet<string>) =>
	(e as { formsVerified?: boolean }).formsVerified === true || accepted.has(e.slug);

function aspectTwins(entries: readonly LexiconEntry[], pair: [string, string]): [LexiconEntry, LexiconEntry] | null {
	const imp = entries.find((e) => e.slug === pair[0]);
	const perf = entries.find((e) => e.slug === pair[1]);
	return imp && perf ? [imp, perf] : null;
}

export function gridCells(
	imp: LexiconEntry,
	perf: LexiconEntry,
	accepted: ReadonlySet<string> = new Set(),
): Array<{ row: number; col: number; form: string | null; note?: string }> | null {
	if (!verified(imp, accepted) || !verified(perf, accepted)) return null;
	const presentImp = imp.forms?.[0];
	const pastImp = imp.forms?.find(isPastMasc);
	const presentPerf = perf.forms?.[0];
	const pastPerf = perf.forms?.find(isPastMasc);
	if (!presentImp || !pastImp || !presentPerf || !pastPerf) return null;
	return [
		{ row: 0, col: 0, form: pastImp },
		{ row: 0, col: 1, form: presentImp },
		{ row: 0, col: 2, form: `budem ${entryLemma(imp)}` },
		{ row: 1, col: 0, form: pastPerf },
		{ row: 1, col: 1, form: presentPerf, note: `${presentPerf}: ${PERFECTIVE_PRESENT_NOTE}` },
		{ row: 1, col: 2, form: null, note: PERFECTIVE_FUTURE_NOTE },
	];
}

const cellLabel = (row: number, col: number) => `${CELL_ROWS[row]} · ${CELL_COLS[col]}`;

type ExampleLine = NonNullable<AspectSide["example"]>;

const lineOf = (s: PairSentence): ExampleLine => {
	const example = s.entry.examples[s.index]!;
	return { sk: exampleText(example), en: example.en, form: s.form };
};

const lineWords = (line: ExampleLine) =>
	new Set(
		line.sk
			.toLowerCase()
			.split(/[^\p{L}]+/u)
			.filter((w) => w.length > 2 && w !== line.form.toLowerCase()),
	);

function exampleLines(imp: LexiconEntry, perf: LexiconEntry): [ExampleLine, ExampleLine] | null {
	const sentences = twinSentences(imp, perf);
	const finiteFirst = (member: "a" | "b", entry: LexiconEntry) => {
		const side = sentences.filter((s) => s.member === member).map(lineOf);
		const finite = side.filter((l) => l.form.toLowerCase() !== entryLemma(entry).toLowerCase());
		return finite.length > 0 ? finite : side;
	};
	const imps = finiteFirst("a", imp);
	const perfs = finiteFirst("b", perf);
	let best: { score: number; pair: [ExampleLine, ExampleLine] } | null = null;
	for (const i of imps) {
		const shared = lineWords(i);
		for (const p of perfs) {
			const overlap = [...lineWords(p)].filter((w) => shared.has(w)).length;
			const score = overlap * 100 - i.sk.length - p.sk.length;
			if (!best || score > best.score) best = { score, pair: [i, p] };
		}
	}
	return best?.pair ?? null;
}

function aspectSketch(imp: LexiconEntry, perf: LexiconEntry, accepted: ReadonlySet<string>): AspectSketch {
	const cells = gridCells(imp, perf, accepted);
	const form = (row: number, col: number) => cells?.find((c) => c.row === row && c.col === col)?.form ?? undefined;
	const examples = exampleLines(imp, perf);
	const side = (entry: LexiconEntry, past?: string, future?: string, example?: ExampleLine): AspectSide => ({
		lemma: entryLemma(entry),
		...(past ? { past } : {}),
		...(future ? { future } : {}),
		...(example ? { example } : {}),
	});
	return {
		imperfective: side(imp, form(0, 0), form(0, 2), examples?.[0]),
		perfective: side(perf, form(1, 0), form(1, 1), examples?.[1]),
	};
}

function explainFor(entries: readonly LexiconEntry[], family: MixupFamily, imp: string, perf: string): PairExtras {
	const explain = familyExplainFor(family, imp, perf);
	const twins = aspectTwins(entries, [imp, perf]);
	return {
		...(family.cue ? { cue: family.cue } : {}),
		...(explain ? { explain } : {}),
		...(twins ? { aspect: aspectSketch(twins[0], twins[1], new Set(family.formsAccepted ?? [])) } : {}),
	};
}

const pairOf = (
	entries: readonly LexiconEntry[],
	family: MixupFamily,
	imp: string,
	perf: string,
	ids: ReadonlyMap<string, string>,
) => ({
	id: ids.get(mixupKey(imp, perf)) ?? mixupKey(imp, perf),
	rule: family.rule,
	bridge: family.bridge,
	...explainFor(entries, family, imp, perf),
});

function gridTasks(
	entries: readonly LexiconEntry[],
	family: MixupFamily,
	unit: UnitId,
	rand: () => number,
	pair: [string, string],
	ids: ReadonlyMap<string, string>,
): LessonItem[] {
	const accepted = new Set(family.formsAccepted ?? []);
	const twins = aspectTwins(entries, pair);
	if (!twins) return [];
	const [imp, perf] = twins;
	const cells = gridCells(imp, perf, accepted);
	if (!cells) return [];
	const askable = cells.filter((c) => c.form !== null);
	return askable.map((target) => {
		const others = shuffle(
			askable.filter((c) => c !== target),
			rand,
		).slice(0, 2);
		const answer = cellLabel(target.row, target.col);
		const task: LessonTask = {
			kind: "grid",
			form: target.form!,
			rows: CELL_ROWS,
			cols: CELL_COLS,
			cells,
			target: { row: target.row, col: target.col },
		};
		const holder = target.row === 0 ? imp : perf;
		return {
			id: `${holder.slug}#task-grid-${target.row}${target.col}`,
			kind: "choose",
			unit,
			slug: holder.slug,
			lemma: entryLemma(holder),
			gloss: holder.en,
			sentence: "",
			translation: "",
			answer,
			before: "",
			after: "",
			hint: "Which cell of the grid does this form belong in?",
			options: shuffle([answer, ...others.map((c) => cellLabel(c.row, c.col))], rand),
			task,
			pair: pairOf(entries, family, imp.slug, perf.slug, ids),
		};
	});
}

const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
function wordsOf(text: string): Array<{ start: number; end: number }> {
	return [...text.matchAll(WORD)].map((m) => ({ start: m.index!, end: m.index! + m[0].length }));
}

const HABIT_WORDS: ReadonlySet<string> = new Set([
	"každý",
	"každá",
	"každé",
	"každú",
	"každoročne",
	"denne",
	"vždy",
	"často",
	"zvyčajne",
	"obvykle",
	"bežne",
	"občas",
]);
const EACH_IN_TIME = "každom";
const TIME_NOUNS: ReadonlySet<string> = new Set([
	"deň",
	"dni",
	"dní",
	"týždeň",
	"týždňa",
	"týždni",
	"týždne",
	"týždňov",
	"mesiac",
	"mesiaca",
	"mesiaci",
	"mesiace",
	"mesiacov",
	"rok",
	"roku",
	"roky",
	"rokov",
	"večer",
	"ráno",
	"noc",
	"hodinu",
	"hodine",
	"hodiny",
	"hodín",
	"minútu",
	"minúty",
	"minút",
	"sekúnd",
	"chvíľu",
	"polhodinu",
]);
const DURATION_WORDS: ReadonlySet<string> = new Set(["dlho"]);
const WHOLE_WORDS: ReadonlySet<string> = new Set(["celý", "celú", "celé"]);
const NUMBER_WORDS: ReadonlySet<string> = new Set([
	"jeden",
	"jedna",
	"jedno",
	"jednu",
	"dva",
	"dve",
	"tri",
	"štyri",
	"päť",
	"šesť",
	"sedem",
	"osem",
	"deväť",
	"desať",
	"jedenásť",
	"dvanásť",
	"pätnásť",
	"dvadsať",
	"tridsať",
	"štyridsať",
	"päťdesiat",
	"šesťdesiat",
	"sedemdesiat",
	"osemdesiat",
	"deväťdesiat",
	"sto",
]);
const HOUR_MINUTE_WORDS: ReadonlySet<string> = new Set(["hodiny", "hodín", "minút", "minúty", "hodinu", "dni", "dní"]);
const PHASE_WORDS: ReadonlySet<string> = new Set(["budem", "budeš", "bude", "budeme", "budete", "budú"]);
const PHASE_STEMS = [
	"začn",
	"začal",
	"začať",
	"začín",
	"prestan",
	"prestaň",
	"prestal",
	"prestať",
	"prestá",
	"skonč",
	"konč",
];
const PERFECTIVE_WORDS: ReadonlySet<string> = new Set(["nakoniec", "konečne"]);
const PERFECTIVE_STEMS = ["podari", "podarí", "stih"];
const FOR_WORD = "za";
const PRESENT_WORDS: ReadonlySet<string> = new Set(["práve"]);

type CueGroup = "habit" | "duration" | "phase" | "perfective" | "present";

const GROUP_REASON: Record<CueGroup, WindowDrop["reason"]> = {
	habit: "a habit cue",
	duration: "a duration cue",
	phase: "a phase verb",
	perfective: "a perfective cue",
	present: "the present-moment cue",
};

const isNumberWord = (w: string) => /^\p{N}+$/u.test(w) || NUMBER_WORDS.has(w);

function cueMarks(sentence: string, tokens: ReadonlyArray<{ start: number; end: number }>): Map<number, CueGroup> {
	const words = tokens.map((t) => sentence.slice(t.start, t.end).toLocaleLowerCase("sk-SK"));
	const marks = new Map<number, CueGroup>();
	const mark = (i: number, group: CueGroup) => {
		if (!marks.has(i)) marks.set(i, group);
	};
	words.forEach((w, i) => {
		const next = words[i + 1];
		if (HABIT_WORDS.has(w)) mark(i, "habit");
		if (w === EACH_IN_TIME && next !== undefined && TIME_NOUNS.has(next)) mark(i, "habit");
		if (DURATION_WORDS.has(w)) mark(i, "duration");
		if (WHOLE_WORDS.has(w) && TIME_NOUNS.has(next ?? "")) {
			mark(i, "duration");
			mark(i + 1, "duration");
		}
		if (HOUR_MINUTE_WORDS.has(w) && i > 0 && isNumberWord(words[i - 1]!)) {
			mark(i - 1, "duration");
			mark(i, "duration");
		}
		if (PHASE_WORDS.has(w) || PHASE_STEMS.some((stem) => w.startsWith(stem))) mark(i, "phase");
		if (PERFECTIVE_WORDS.has(w) || PERFECTIVE_STEMS.some((stem) => w.startsWith(stem))) mark(i, "perfective");
		if (w === FOR_WORD && (TIME_NOUNS.has(next ?? "") || TIME_NOUNS.has(words[i + 2] ?? ""))) mark(i, "perfective");
		if (PRESENT_WORDS.has(w)) mark(i, "present");
	});
	return marks;
}

type WindowDrop = {
	text: string;
	reason:
		| "overlaps the cue"
		| "repeats the cue"
		| "contains the form"
		| "touches the form"
		| "crosses a comma"
		| "a habit cue"
		| "a duration cue"
		| "a phase verb"
		| "a perfective cue"
		| "the present-moment cue"
		| "only function words"
		| "repeats another window";
};

export function cueWindowReport(
	sentence: string,
	span: string,
	form?: string,
	keep: readonly string[] = [],
): { kept: string[]; dropped: WindowDrop[] } {
	const none = { kept: [] as string[], dropped: [] as WindowDrop[] };
	const at = sentence.indexOf(span);
	if (at < 0 || span.length === 0) return none;
	const tokens = wordsOf(sentence);
	const first = tokens.findIndex((t) => t.start === at);
	const last = tokens.findIndex((t) => t.end === at + span.length);
	if (first < 0 || last < first || sentence.slice(tokens[first]!.start, tokens[last]!.end) !== span) return none;
	const n = last - first + 1;
	let formFirst = -1;
	let formLast = -1;
	if (form) {
		const fa = sentence.indexOf(form);
		const fi = fa < 0 ? -1 : tokens.findIndex((t) => t.start === fa);
		const fl = fa < 0 ? -1 : tokens.findIndex((t) => t.end === fa + form.length);
		if (fi >= 0 && fl >= fi) [formFirst, formLast] = [fi, fl];
	}
	const marks = cueMarks(sentence, tokens);
	const kept: string[] = [];
	const dropped: WindowDrop[] = [];
	for (let k = 0; k + n <= tokens.length; k++) {
		const a = k;
		const b = k + n - 1;
		const text = sentence.slice(tokens[a]!.start, tokens[b]!.end);
		const drop = (reason: WindowDrop["reason"]) => dropped.push({ text, reason });
		let cue: CueGroup | undefined;
		for (let i = a; i <= b && cue === undefined; i++) cue = marks.get(i);
		if (a <= last && b >= first) drop("overlaps the cue");
		else if (text === span) drop("repeats the cue");
		else if (formFirst >= 0 && a <= formLast && b >= formFirst) drop("contains the form");
		else if (formFirst >= 0 && (b === formFirst - 1 || a === formLast + 1)) drop("touches the form");
		else if (text.includes(",")) drop("crosses a comma");
		else if (cue !== undefined && !keep.includes(text)) drop(GROUP_REASON[cue]);
		else if (wordsOf(text).every((w) => STOPWORDS.has(text.slice(w.start, w.end).toLocaleLowerCase("sk-SK"))))
			drop("only function words");
		else if (kept.includes(text)) drop("repeats another window");
		else kept.push(text);
	}
	return { kept, dropped };
}

export function cueWindows(sentence: string, span: string, form?: string, keep: readonly string[] = []): string[] {
	return cueWindowReport(sentence, span, form, keep).kept;
}

export function spanCueGroups(sentence: string, span: string): CueGroup[] {
	const at = sentence.indexOf(span);
	if (at < 0 || span.length === 0) return [];
	const tokens = wordsOf(sentence);
	const first = tokens.findIndex((t) => t.start === at);
	const last = tokens.findIndex((t) => t.end === at + span.length);
	if (first < 0 || last < first) return [];
	const marks = cueMarks(sentence, tokens);
	const groups = new Set<CueGroup>();
	for (let i = first; i <= last; i++) {
		const g = marks.get(i);
		if (g !== undefined) groups.add(g);
	}
	return [...groups];
}

export function cueQuestion(entries: readonly LexiconEntry[], family: MixupFamily, row: MixupProbe): string | null {
	const entry = entries.find((e) => e.slug === row.slug);
	const pair = family.pairs.find(([x, y]) => x === row.slug || y === row.slug);
	if (!entry || !pair || !row.form) return null;
	const twin = entries.find((e) => e.slug === (pair[0] === row.slug ? pair[1] : pair[0]));
	if (!twin) return null;
	const theirs =
		row.form === entryLemma(entry)
			? entryLemma(twin)
			: parallelForm(entry, twin, row.form, new Set(family.formsAccepted ?? []));
	if (theirs === null) return null;
	return `Which word made it ${row.form} and not ${theirs}?`;
}

function cueTasks(
	entries: readonly LexiconEntry[],
	family: MixupFamily,
	unit: UnitId,
	rand: () => number,
	slugs: ReadonlySet<string>,
	ids: ReadonlyMap<string, string>,
): LessonItem[] {
	const out: LessonItem[] = [];
	(family.probes ?? []).forEach((row: MixupProbe, index) => {
		if (!row.approved || !row.span || !slugs.has(row.slug)) return;
		const entry = entries.find((e) => e.slug === row.slug);
		const pair = family.pairs.find(([x, y]) => x === row.slug || y === row.slug);
		if (!entry || !pair) return;
		const windows = cueWindows(row.sk, row.span, row.form, row.cueKeep ?? []);
		if (windows.length < 3) return;
		const question = cueQuestion(entries, family, row);
		if (question === null) return;
		const translation = row.en ?? entry.examples.find((x) => exampleText(x) === row.sk)?.en ?? "";
		out.push({
			id: `${entry.slug}#task-cue-${index}`,
			kind: "choose",
			unit,
			slug: entry.slug,
			lemma: entryLemma(entry),
			gloss: entry.en,
			sentence: row.sk,
			translation,
			answer: row.span,
			before: "",
			after: "",
			hint: question,
			options: shuffle([row.span, ...shuffle(windows, rand).slice(0, 3)], rand),
			task: { kind: "cue", span: row.span, phrase: row.phrase ?? row.type, question },
			pair: pairOf(entries, family, pair[0], pair[1], ids),
		});
	});
	return out;
}

export function aspectTasks(
	entries: readonly LexiconEntry[],
	pairs: readonly PairDef[],
	unit: UnitId,
	seed: number,
	recent?: ReadonlySet<string>,
): LessonItem[] {
	const family = aspectFamily();
	if (!family) return [];
	const rand = rng(seed);
	const twins: Array<[string, string]> = [];
	const ids = new Map<string, string>();
	for (const p of pairs) {
		const members = pairMembers(entries, p);
		if (!members) continue;
		const key = mixupKey(members[0].slug, members[1].slug);
		const listed = family.pairs.find(([x, y]) => mixupKey(x, y) === key);
		if (!listed) continue;
		twins.push(listed);
		ids.set(key, p.id);
	}
	if (twins.length === 0) return [];
	const grids = twins.flatMap((pair) => gridTasks(entries, family, unit, rand, pair, ids));
	const slugs = new Set(twins.flat());
	const pool = shuffle([...grids, ...cueTasks(entries, family, unit, rand, slugs, ids)], rand);
	return [...pool.filter((t) => !recent?.has(t.id)), ...pool.filter((t) => recent?.has(t.id))];
}

export function aspectPairInfo(entries: readonly LexiconEntry[]): (pair: PairDef) => PairExtras | undefined {
	const family = aspectFamily();
	return (pair) => {
		const members = pairMembers(entries, pair);
		if (!family || !members) return undefined;
		const key = mixupKey(members[0].slug, members[1].slug);
		const twins = family.pairs.find(([x, y]) => mixupKey(x, y) === key);
		return twins ? explainFor(entries, family, twins[0], twins[1]) : undefined;
	};
}

export function pairsLessonFor(
	entries: readonly LexiconEntry[],
	unit: UnitId,
	opts: { seed: number; recent?: ReadonlySet<string> },
): LessonPlan {
	const chapter = unit.startsWith("pairs-") ? unit.slice("pairs-".length) : unit;
	const tasks = aspectTasks(entries, chapterPairs(chapter), unit, opts.seed, opts.recent);
	return buildPairsLesson(entries, unit, {
		seed: opts.seed,
		recent: opts.recent,
		tasks,
		pairInfo: aspectPairInfo(entries),
	});
}
