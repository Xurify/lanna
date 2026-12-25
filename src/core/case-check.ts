import { entryLemma, type LexiconEntry } from "./review.ts";

export type GrammaticalCase =
	| "nominative"
	| "genitive"
	| "dative"
	| "accusative"
	| "locative"
	| "instrumental"
	| "prepositional";
type CaseNumber = "singular" | "plural";

interface Cell {
	grammaticalCase: GrammaticalCase;
	number: CaseNumber;
}

export interface NamedForm {
	form: string;
	name: string;
}

export interface CaseIssue {
	rule: "case-after-preposition" | "object-case" | "verb-person";
	start: number;
	end: number;
	found: string;
	word: string;
	slug?: string;
	trigger: string;
	wants: string[];
	forms: NamedForm[];
}

export interface FormLookup {
	entriesOf(form: string): readonly LexiconEntry[];
}

const WORD = /[\p{L}\p{M}]+/gu;

const SLOVAK_GOVERNMENT: Record<string, GrammaticalCase[]> = {
	bez: ["genitive"],
	do: ["genitive"],
	od: ["genitive"],
	odo: ["genitive"],
	z: ["genitive"],
	zo: ["genitive"],
	u: ["genitive"],
	okrem: ["genitive"],
	podľa: ["genitive"],
	počas: ["genitive"],
	namiesto: ["genitive"],
	k: ["dative"],
	ku: ["dative"],
	kvôli: ["dative"],
	vďaka: ["dative"],
	oproti: ["dative"],
	s: ["instrumental"],
	so: ["instrumental"],
	cez: ["accusative"],
	pre: ["accusative"],
	pri: ["locative"],
	v: ["locative", "accusative"],
	vo: ["locative", "accusative"],
	na: ["locative", "accusative"],
	o: ["locative", "accusative"],
	po: ["locative", "accusative"],
	nad: ["instrumental", "accusative"],
	pod: ["instrumental", "accusative"],
	pred: ["instrumental", "accusative"],
	medzi: ["instrumental", "accusative"],
	za: ["instrumental", "accusative", "genitive"],
};

const RUSSIAN_GOVERNMENT: Record<string, GrammaticalCase[]> = {
	без: ["genitive"],
	до: ["genitive"],
	из: ["genitive"],
	от: ["genitive"],
	у: ["genitive"],
	для: ["genitive"],
	к: ["dative"],
	ко: ["dative"],
	через: ["accusative"],
	про: ["accusative"],
	при: ["prepositional"],
	в: ["prepositional", "accusative"],
	во: ["prepositional", "accusative"],
	на: ["prepositional", "accusative"],
	о: ["prepositional", "accusative"],
	об: ["prepositional", "accusative"],
	с: ["instrumental", "genitive", "accusative"],
	со: ["instrumental", "genitive", "accusative"],
	над: ["instrumental"],
	под: ["instrumental", "accusative"],
	перед: ["instrumental"],
	между: ["instrumental", "genitive"],
	за: ["instrumental", "accusative"],
};

const GOVERNMENT: Readonly<Record<string, Readonly<Record<string, GrammaticalCase[]>>>> = {
	slovak: SLOVAK_GOVERNMENT,
	russian: RUSSIAN_GOVERNMENT,
};

const SLOVAK_TRANSITIVE = new Set([
	"mať",
	"chcieť",
	"vidieť",
	"čítať",
	"písať",
	"kúpiť",
	"kupovať",
	"piť",
	"jesť",
	"potrebovať",
	"hľadať",
	"poznať",
	"milovať",
	"ľúbiť",
	"robiť",
	"variť",
	"brať",
	"vziať",
	"počúvať",
	"študovať",
	"nájsť",
	"stretnúť",
	"navštíviť",
	"otvoriť",
	"zatvoriť",
	"zaplatiť",
	"predať",
	"predávať",
	"objednať",
]);
const RUSSIAN_TRANSITIVE = new Set([
	"хотеть",
	"видеть",
	"читать",
	"писать",
	"купить",
	"покупать",
	"пить",
	"есть",
	"искать",
	"знать",
	"любить",
	"готовить",
	"слушать",
	"изучать",
	"найти",
	"встретить",
	"открыть",
	"закрыть",
]);

const SLOVAK_FIRST_SECOND_PERSON = /(?:m|š|me|te)$/u;
const RUSSIAN_FIRST_SECOND_PERSON = /(?:ю|у|шь|ем|ём|им|ете|ёте|ите)$/u;

const SLOVAK_PERSON: Record<string, { ending: string; name: string }> = {
	ja: { ending: "m", name: "first person singular" },
	ty: { ending: "š", name: "second person singular" },
	my: { ending: "me", name: "first person plural" },
	vy: { ending: "te", name: "second person plural" },
};
const SLOVAK_CLITIC = new Set([
	"sa",
	"si",
	"ho",
	"ju",
	"ich",
	"to",
	"ti",
	"mi",
	"mu",
	"jej",
	"vám",
	"nám",
	"vás",
	"nás",
]);
const JOINS_SUBJECTS = new Set(["a", "i", "aj", "alebo", "ani", "ako", "než", "či"]);

const HOMOGRAPHS: Readonly<Record<string, ReadonlySet<string>>> = {
	slovak: new Set(["druhom", "rada", "svetom", "nula"]),
	russian: new Set(["черту", "черепах", "ванной", "теплом", "политика", "полночь"]),
};
const SLOVAK_SOFT_STEM = /[cčďťňľšžj]$/u;
const RUSSIAN_WHAT_KIND_OF = /(?:^|[^\p{L}])(?:что|чё)(?:\s+(?:это|ещё|еще|там|ты|он|она|они|вы))*\s*$/iu;
const RUSSIAN_SECOND_LOCATIVE = /[ую]$/u;

const unique = <T>(values: readonly T[]): T[] => [...new Set(values)];

function capitalizedLike(word: string, like: string): string {
	const first = like[0] ?? "";
	return first !== first.toLowerCase() ? (word[0] ?? "").toUpperCase() + word.slice(1) : word;
}

type Table = Map<string, Cell[]>;

function slovakNounTable(entry: LexiconEntry): Table | null {
	const lemma = entryLemma(entry).toLowerCase();
	const forms = new Set((entry.forms ?? []).map((form) => form.toLowerCase()));
	if (entry.pos !== "noun" || forms.size < 3 || /\s/u.test(lemma)) return null;
	const table: Table = new Map();
	const put = (form: string, number: CaseNumber, ...cases: GrammaticalCase[]) => {
		if (form !== lemma && !forms.has(form)) return;
		table.set(form, [...(table.get(form) ?? []), ...cases.map((grammaticalCase) => ({ grammaticalCase, number }))]);
	};
	if (entry.gender === "feminine" && lemma.endsWith("a")) {
		const stem = lemma.slice(0, -1);
		const hard = forms.has(`${stem}y`);
		put(lemma, "singular", "nominative");
		put(`${stem}u`, "singular", "accusative");
		put(`${stem}ou`, "singular", "instrumental");
		if (hard) {
			put(`${stem}y`, "singular", "genitive");
			put(`${stem}y`, "plural", "nominative", "accusative");
			put(`${stem}e`, "singular", "dative", "locative");
		} else {
			put(`${stem}e`, "singular", "genitive");
			put(`${stem}e`, "plural", "nominative", "accusative");
			put(`${stem}i`, "singular", "dative", "locative");
		}
		put(`${stem}ami`, "plural", "instrumental");
		return table;
	}
	const instrumental = [...forms].filter((form) => form.endsWith("om"));
	if (instrumental.length !== 1) return null;
	const stem = instrumental[0]!.slice(0, -2);
	if (entry.gender === "masculine-animate" && /[^aeiouyáéíóúý]$/u.test(lemma)) {
		put(lemma, "singular", "nominative");
		put(`${stem}a`, "singular", "genitive", "accusative");
		put(`${stem}ovi`, "singular", "dative", "locative");
		put(`${stem}om`, "singular", "instrumental");
		put(`${stem}om`, "plural", "dative");
		put(`${stem}och`, "plural", "locative");
		put(`${stem}ov`, "plural", "genitive", "accusative");
		return table;
	}
	if (entry.gender === "masculine-inanimate" && /[^aeiouyáéíóúý]$/u.test(lemma)) {
		put(lemma, "singular", "nominative", "accusative");
		put(`${stem}a`, "singular", "genitive");
		put(`${stem}u`, "singular", "genitive", "dative", "locative");
		if (!SLOVAK_SOFT_STEM.test(stem)) put(`${stem}e`, "singular", "locative");
		put(`${stem}i`, "singular", "locative");
		put(`${stem}om`, "singular", "instrumental");
		put(`${stem}om`, "plural", "dative");
		put(`${stem}och`, "plural", "locative");
		put(`${stem}ov`, "plural", "genitive");
		return table;
	}
	if (entry.gender === "neuter" && lemma.endsWith("o")) {
		put(lemma, "singular", "nominative", "accusative");
		put(`${stem}a`, "singular", "genitive");
		put(`${stem}u`, "singular", "dative", "locative");
		put(`${stem}e`, "singular", "locative");
		put(`${stem}om`, "singular", "instrumental");
		put(`${stem}ami`, "plural", "instrumental");
		return table;
	}
	return null;
}

const TAG_CASES: readonly GrammaticalCase[] = [
	"nominative",
	"genitive",
	"dative",
	"accusative",
	"instrumental",
	"prepositional",
];

function taggedNounTable(entry: LexiconEntry): Table | null {
	if (entry.pos !== "noun" || !entry.formTags) return null;
	const table: Table = new Map();
	for (const [form, tags] of Object.entries(entry.formTags)) {
		const cells = tags.flatMap((tag): Cell[] => {
			const parts = tag.split(/\s+/u);
			const number = parts.includes("plural") ? "plural" : parts.includes("singular") ? "singular" : null;
			const cases = TAG_CASES.filter((name) => parts.includes(name));
			return number ? cases.map((grammaticalCase) => ({ grammaticalCase, number })) : [];
		});
		if (cells.length) table.set(form.toLowerCase(), cells);
	}
	for (const cells of table.values())
		if (cells.some((cell) => cell.grammaticalCase === "nominative" && cell.number === "plural"))
			cells.push({ grammaticalCase: "accusative", number: "plural" });
	return table.size >= 4 ? table : null;
}

const tables = new WeakMap<LexiconEntry, Map<string, Table | null>>();

function nounTable(entry: LexiconEntry, language: string): Table | null {
	const kept = tables.get(entry) ?? new Map<string, Table | null>();
	if (!kept.has(language)) {
		kept.set(language, language === "slovak" ? slovakNounTable(entry) : taggedNounTable(entry));
		tables.set(entry, kept);
	}
	return kept.get(language)!;
}

interface Reading {
	entry: LexiconEntry;
	table: Table;
	cells: Cell[];
}

function nounReadings(form: string, language: string, lookup: FormLookup): Reading[] | null {
	const entries = lookup.entriesOf(form);
	if (!entries.length || HOMOGRAPHS[language]?.has(form)) return null;
	const readings: Reading[] = [];
	for (const entry of entries) {
		const table = nounTable(entry, language);
		const cells = table?.get(form);
		if (!table || !cells) return null;
		const masculineDative =
			cells.every((cell) => cell.grammaticalCase === "dative") && RUSSIAN_SECOND_LOCATIVE.test(form);
		if (language === "russian" && masculineDative) return null;
		readings.push({ entry, table, cells });
	}
	return readings;
}

function formsInCases(reading: Reading, cases: readonly GrammaticalCase[]): NamedForm[] {
	const numbers = unique(reading.cells.map((cell) => cell.number));
	const number = numbers.includes("singular") ? "singular" : "plural";
	return cases.flatMap((grammaticalCase) => {
		const forms = [...reading.table]
			.filter(([, cells]) => cells.some((c) => c.grammaticalCase === grammaticalCase && c.number === number))
			.map(([form]) => form);
		return forms.length === 1 ? [{ form: forms[0]!, name: `${grammaticalCase} ${number}` }] : [];
	});
}

export function hasCaseCheck(language: string): boolean {
	return language in GOVERNMENT;
}

export function checkCases(text: string, language: string, lookup: FormLookup): CaseIssue[] {
	const government = GOVERNMENT[language];
	if (!government) return [];
	const words = [...text.matchAll(WORD)].map((match) => ({
		text: match[0],
		lower: match[0].toLowerCase(),
		start: match.index,
		end: match.index + match[0].length,
	}));
	const joined = (i: number) => i + 1 < words.length && /^\s+$/u.test(text.slice(words[i]!.end, words[i + 1]!.start));
	const isName = (i: number) => {
		const word = words[i]!;
		const opens = i === 0 || /[.!?\n]/u.test(text.slice(words[i - 1]!.end, word.start));
		return !opens && word.text[0] !== word.text[0]!.toLowerCase();
	};
	const issues: CaseIssue[] = [];
	const wrongCase = (
		i: number,
		noun: number,
		rule: CaseIssue["rule"],
		wanted: readonly GrammaticalCase[],
		counts: (reading: Reading) => boolean = () => true,
	) => {
		const word = words[noun]!;
		const readings = nounReadings(word.lower, language, lookup);
		if (!readings || !readings.every(counts)) return;
		if (readings.some((reading) => reading.cells.some((cell) => wanted.includes(cell.grammaticalCase)))) return;
		const reading = readings[0]!;
		const forms = readings.length === 1 ? formsInCases(reading, wanted) : [];
		issues.push({
			rule,
			start: words[i]!.start,
			end: word.end,
			found: text.slice(words[i]!.start, word.end),
			word: word.text,
			...(readings.length === 1 ? { slug: reading.entry.slug } : {}),
			trigger: words[i]!.text,
			wants: [...wanted],
			forms: forms.map((named) => ({ ...named, form: capitalizedLike(named.form, word.text) })),
		});
	};

	for (let i = 0; i < words.length - 1; i++) {
		if (!joined(i) || isName(i + 1) || text[words[i]!.start - 1] === "-") continue;
		if (words[i]!.lower === "за" && RUSSIAN_WHAT_KIND_OF.test(text.slice(0, words[i]!.start))) continue;
		const wanted = government[words[i]!.lower];
		if (wanted) wrongCase(i, i + 1, "case-after-preposition", wanted);
	}

	const transitive = language === "slovak" ? SLOVAK_TRANSITIVE : RUSSIAN_TRANSITIVE;
	const personal = language === "slovak" ? SLOVAK_FIRST_SECOND_PERSON : RUSSIAN_FIRST_SECOND_PERSON;
	for (let i = 0; i < words.length - 1; i++) {
		if (!joined(i) || isName(i + 1) || !personal.test(words[i]!.lower)) continue;
		const verbs = lookup.entriesOf(words[i]!.lower);
		if (!verbs.length || !verbs.every((verb) => verb.pos === "verb" && transitive.has(entryLemma(verb)))) continue;
		wrongCase(i, i + 1, "object-case", ["accusative"], (reading) =>
			reading.cells.every((cell) => cell.grammaticalCase === "nominative"),
		);
	}

	if (language === "slovak") {
		for (let i = 0; i < words.length - 1; i++) {
			const person = SLOVAK_PERSON[words[i]!.lower];
			if (!person || (i > 0 && (JOINS_SUBJECTS.has(words[i - 1]!.lower) || words[i - 1]!.lower in SLOVAK_PERSON)))
				continue;
			let verb = i + 1;
			while (verb < words.length && joined(verb - 1) && SLOVAK_CLITIC.has(words[verb]!.lower)) verb++;
			if (verb >= words.length || !joined(verb - 1)) continue;
			const form = words[verb]!.lower;
			const negated = form.startsWith("ne") && lookup.entriesOf(form).length === 0;
			const plain = negated ? form.slice(2) : form;
			const entries = lookup.entriesOf(plain);
			if (entries.length !== 1 || entries[0]!.pos !== "verb") continue;
			const known = new Set([entryLemma(entries[0]!), ...(entries[0]!.forms ?? [])].map((f) => f.toLowerCase()));
			const stem = ["me", "te", "m", "š", ""]
				.filter((ending) => plain.endsWith(ending))
				.map((ending) => plain.slice(0, plain.length - ending.length))
				.find((candidate) => ["m", "š", "me", "te"].every((ending) => known.has(candidate + ending)));
			if (stem === undefined || plain === stem + person.ending) continue;
			const right = `${negated ? "ne" : ""}${stem}${person.ending}`;
			issues.push({
				rule: "verb-person",
				start: words[i]!.start,
				end: words[verb]!.end,
				found: text.slice(words[i]!.start, words[verb]!.end),
				word: words[verb]!.text,
				slug: entries[0]!.slug,
				trigger: words[i]!.text,
				wants: [person.name],
				forms: [{ form: capitalizedLike(right, words[verb]!.text), name: person.name }],
			});
		}
	}
	return issues.sort((a, b) => a.start - b.start);
}
