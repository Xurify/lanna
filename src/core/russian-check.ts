/**
 * Russian rules a program can check for certain (2026-12-07).
 *
 * The same contract as the Slovak checker (core/slovak-check.ts): each rule
 * here has one right answer and needs no judgment, so a hit is evidence the
 * tutor can quote. No hit proves nothing. Every word list is closed, and a
 * rule fires only on the forms it names, so a correct sentence stays clean
 * (tests run every shipped Russian story sentence through it).
 *
 *   жи/ши, ча/ща, чу/щу      no ы after ж ш ч щ, no я/ю after ч щ
 *   г к х + и                no ы after г к х
 *   one script per word      no Latin look-alike letter inside a Cyrillic word
 *   -ся / -сь                -ся after a consonant, -сь after a vowel
 *   -тся / -ться             infinitive after хочу, могу, надо, буду; -тся after он, она
 *   со мной, ко мне, обо мне the preposition takes a vowel before these words
 *   prepositions and case    у меня, для тебя, с ним, к нему: the case the preposition governs
 *   у него, к ней            н- on a third-person pronoun after a preposition
 *   живу в Москве            a verb of being somewhere takes в + prepositional
 *   на улице                 улица and остановка take на
 *   к маме                   к takes the dative
 *   у мамы, с мамой          person nouns after one-case prepositions
 *   вижу брата, вижу маму    the accusative object (animate masculine = genitive)
 *   мой брат, моя мама       possessive and noun agree in gender
 *   не знаю                  не is written apart from a verb
 *   потому что, чтобы        spelling of the two conjunctions
 *   буду + imperfective      no perfective infinitive after буду or начал
 */

export interface RussianIssue {
	rule:
		| "hushing-spelling"
		| "velar-spelling"
		| "mixed-script"
		| "reflexive-ending"
		| "tsya-tsa"
		| "vocalized-preposition"
		| "pronoun-case"
		| "n-pronoun"
		| "location-case"
		| "na-place"
		| "k-dative"
		| "preposition-case"
		| "animate-accusative"
		| "gender-agreement"
		| "ne-separate"
		| "potomu-chto"
		| "chtoby"
		| "budu-perfective"
		| "phase-perfective";
	/** The text as written. */
	found: string;
	/** What standard Russian writes instead, when there is one answer. */
	fix?: string;
	/** One plain sentence for the tutor. */
	why: string;
}

export interface RussianCheck {
	verified: boolean;
	issues: RussianIssue[];
}

const WORD = /[\p{L}\p{M}]+/gu;
const COMBINING_ACUTE = /\u0301/gu;
const CONSONANT = "бвгджзйклмнпрстфхцчшщ";

function bare(word: string): string {
	return word.normalize("NFD").replace(COMBINING_ACUTE, "").normalize("NFC").toLocaleLowerCase("ru");
}

function capitalized(word: string, like: string): string {
	return like[0] === like[0]!.toLocaleUpperCase("ru") && like[0] !== like[0]!.toLocaleLowerCase("ru")
		? word[0]!.toLocaleUpperCase("ru") + word.slice(1)
		: word;
}

// ─── Spelling ───────────────────────────────────────────────────────────────

const HUSHING = /[жшчщ]ы|[чщ][яю]/u;
const HUSHING_FIX: Record<string, string> = { ы: "и", я: "а", ю: "у" };
const VELAR = /[гкх]ы/u;
const VELAR_EXCEPTION = /^(кыш|кыр|кыз)/u;

const LATIN_TO_CYRILLIC: Record<string, string> = {
	a: "а",
	c: "с",
	e: "е",
	o: "о",
	p: "р",
	x: "х",
	y: "у",
	A: "А",
	B: "В",
	C: "С",
	E: "Е",
	H: "Н",
	K: "К",
	M: "М",
	O: "О",
	P: "Р",
	T: "Т",
	X: "Х",
	Y: "У",
	á: "а",
	é: "е",
	ó: "о",
	ý: "у",
};

// ─── Reflexive endings ──────────────────────────────────────────────────────

const PAST_REFLEXIVE_AFTER_VOWEL = /л([аои])ся$/u;
const PRESENT_REFLEXIVE_AFTER_VOWEL = /([аея])юся$/u;
const PLURAL_REFLEXIVE_AFTER_VOWEL = /теся$/u;
const REFLEXIVE_EXCEPTIONS = new Set(["голося"]);
const CONSONANT_SIS = new RegExp(`[${CONSONANT}ь]сь$`, "u");

const INFINITIVE_AFTER = new Set([
	"хочу",
	"хочешь",
	"хочет",
	"хотим",
	"хотите",
	"хотят",
	"хотел",
	"хотела",
	"хотели",
	"могу",
	"можешь",
	"можем",
	"можете",
	"могут",
	"мог",
	"могла",
	"могли",
	"надо",
	"нужно",
	"нельзя",
	"можно",
	"люблю",
	"любишь",
	"любит",
	"любим",
	"любите",
	"любят",
	"буду",
	"будешь",
	"будет",
	"будем",
	"будете",
	"будут",
	"умею",
	"умеешь",
	"умеет",
	"должен",
	"должна",
	"должно",
	"должны",
	"пора",
	"начал",
	"начала",
	"начали",
	"стал",
	"стала",
	"стали",
	"перестал",
	"перестала",
	"перестали",
]);
const THIRD_PERSON_SUBJECT = new Set(["он", "она", "оно", "кто"]);
const DATIVE_PRONOUN = new Set(["мне", "тебе", "ему", "ей", "нам", "вам", "им", "себе"]);

// ─── Prepositions ───────────────────────────────────────────────────────────

const VOCALIZED_BEFORE: Record<string, { full: string; words: ReadonlySet<string> }> = {
	с: { full: "со", words: new Set(["мной", "мною", "всем", "всеми", "всей", "всех", "всего", "всё", "все"]) },
	к: { full: "ко", words: new Set(["мне", "всем", "всему", "всей"]) },
	в: { full: "во", words: new Set(["мне", "всём", "всем", "всех", "всего", "всё", "все", "всей"]) },
	о: { full: "обо", words: new Set(["мне", "всём", "всех", "всем"]) },
	над: { full: "надо", words: new Set(["мной", "мною"]) },
	под: { full: "подо", words: new Set(["мной", "мною"]) },
	перед: { full: "передо", words: new Set(["мной", "мною"]) },
};
const V_BEFORE_CLUSTER = new RegExp(`^[вф][${CONSONANT}]`, "u");
const S_BEFORE_CLUSTER = new RegExp(`^[сзшжщ][${CONSONANT}]`, "u");
const O_BEFORE_VOWEL = /^[аиоуэы]/u;

type Case = "nominative" | "genitive" | "dative" | "accusative" | "instrumental" | "prepositional";

const PRONOUNS: Record<string, Record<Case, string>> = {
	я: {
		nominative: "я",
		genitive: "меня",
		dative: "мне",
		accusative: "меня",
		instrumental: "мной",
		prepositional: "мне",
	},
	ты: {
		nominative: "ты",
		genitive: "тебя",
		dative: "тебе",
		accusative: "тебя",
		instrumental: "тобой",
		prepositional: "тебе",
	},
	мы: {
		nominative: "мы",
		genitive: "нас",
		dative: "нам",
		accusative: "нас",
		instrumental: "нами",
		prepositional: "нас",
	},
	вы: {
		nominative: "вы",
		genitive: "вас",
		dative: "вам",
		accusative: "вас",
		instrumental: "вами",
		prepositional: "вас",
	},
	он: {
		nominative: "он",
		genitive: "него",
		dative: "нему",
		accusative: "него",
		instrumental: "ним",
		prepositional: "нём",
	},
	она: {
		nominative: "она",
		genitive: "неё",
		dative: "ней",
		accusative: "неё",
		instrumental: "ней",
		prepositional: "ней",
	},
	они: {
		nominative: "они",
		genitive: "них",
		dative: "ним",
		accusative: "них",
		instrumental: "ними",
		prepositional: "них",
	},
};
const CASES_OF_FORM = new Map<string, { lemma: string; cases: Set<Case> }>();
for (const [lemma, forms] of Object.entries(PRONOUNS)) {
	for (const [c, form] of Object.entries(forms) as [Case, string][]) {
		const entry = CASES_OF_FORM.get(form) ?? { lemma, cases: new Set<Case>() };
		entry.cases.add(c);
		CASES_OF_FORM.set(form, entry);
	}
}
for (const [variant, form] of [
	["мною", "мной"],
	["тобою", "тобой"],
	["нею", "ней"],
	["нее", "неё"],
	["нем", "нём"],
] as const) {
	CASES_OF_FORM.set(variant, CASES_OF_FORM.get(form)!);
}

/** The cases each preposition governs, the one assumed for a fix first. */
const PREPOSITION_CASES: Record<string, readonly Case[]> = {
	у: ["genitive"],
	без: ["genitive"],
	для: ["genitive"],
	от: ["genitive"],
	до: ["genitive"],
	из: ["genitive"],
	после: ["genitive"],
	около: ["genitive"],
	кроме: ["genitive"],
	вокруг: ["genitive"],
	возле: ["genitive"],
	мимо: ["genitive"],
	среди: ["genitive"],
	вместо: ["genitive"],
	напротив: ["genitive"],
	к: ["dative"],
	ко: ["dative"],
	над: ["instrumental"],
	перед: ["instrumental"],
	передо: ["instrumental"],
	о: ["prepositional"],
	об: ["prepositional"],
	обо: ["prepositional"],
	при: ["prepositional"],
	про: ["accusative"],
	через: ["accusative"],
	с: ["instrumental", "genitive", "accusative"],
	со: ["instrumental", "genitive", "accusative"],
	в: ["prepositional", "accusative"],
	во: ["prepositional", "accusative"],
	на: ["prepositional", "accusative"],
	за: ["instrumental", "accusative"],
	под: ["instrumental", "accusative"],
	подо: ["instrumental", "accusative"],
	по: ["dative", "accusative", "prepositional"],
	между: ["instrumental"],
};
const VOWEL_FORM_OF: Record<string, Record<string, string>> = {
	мной: { с: "со", к: "ко", над: "надо", под: "подо", перед: "передо" },
	мне: { к: "ко", в: "во", о: "обо", с: "со" },
};

const N_PRONOUN: Record<string, string> = {
	его: "него",
	ему: "нему",
	им: "ним",
	ими: "ними",
	их: "них",
	ей: "ней",
	ею: "нею",
	её: "неё",
	ее: "неё",
};

/** его, её and их are also possessives, which can stand alone after с (сравнить с его). */
const POSSESSIVE_PRONOUN = new Set(["его", "её", "ее", "их"]);
const N_BEFORE_POSSESSIVE = new Set(["у", "к", "от", "для", "без", "до", "из", "около"]);

const STATIC_VERBS = new Set([
	"живу",
	"живёшь",
	"живешь",
	"живёт",
	"живет",
	"живём",
	"живем",
	"живёте",
	"живете",
	"живут",
	"жил",
	"жила",
	"жило",
	"жили",
	"жить",
	"нахожусь",
	"находишься",
	"находится",
	"находимся",
	"находитесь",
	"находятся",
	"находился",
	"находилась",
	"находились",
	"учусь",
	"учишься",
	"учится",
	"учимся",
	"учитесь",
	"учатся",
	"учился",
	"училась",
	"учились",
	"сижу",
	"сидишь",
	"сидит",
	"сидим",
	"сидите",
	"сидят",
	"сидел",
	"сидела",
	"сидели",
	"отдыхаю",
	"отдыхаешь",
	"отдыхает",
	"отдыхаем",
	"отдыхаете",
	"отдыхают",
	"отдыхал",
	"отдыхала",
	"отдыхали",
]);
/** Nouns whose prepositional after в ends in -у (the second locative), and
 *  accusatives of time, measure and manner that stay -у after в. */
const V_PLUS_U_IS_RIGHT = new Set([
	"саду",
	"лесу",
	"шкафу",
	"углу",
	"году",
	"порту",
	"аэропорту",
	"снегу",
	"бою",
	"раю",
	"строю",
	"дыму",
	"пруду",
	"ряду",
	"крыму",
	"носу",
	"рту",
	"глазу",
	"бреду",
	"тылу",
	"плену",
	"долгу",
	"цвету",
	"пылу",
	"мозгу",
	"гробу",
	"соку",
	"меду",
	"мёду",
	"чаю",
	"мелу",
	"лбу",
	"дому",
	"полку",
	"часу",
	"бору",
	"среду",
	"пятницу",
	"субботу",
	"неделю",
	"минуту",
	"секунду",
	"меру",
	"ногу",
	"пользу",
	"силу",
	"шутку",
	"старину",
	"длину",
	"ширину",
	"высоту",
	"глубину",
	"толщину",
	"одиночку",
	"обнимку",
	"рассрочку",
	"складчину",
	"охотку",
	"эту",
	"ту",
	"мою",
	"твою",
	"свою",
	"нашу",
	"вашу",
	"одну",
	"всю",
	"саму",
]);

const NA_PLACES: Record<string, string> = {
	улице: "на улице",
	улицу: "на улицу",
	улицах: "на улицах",
	остановке: "на остановке",
	остановку: "на остановку",
};

// ─── Nouns the rules know ───────────────────────────────────────────────────

/** Person nouns in the nominative that a learner puts after a preposition unchanged. */
const PERSON_NOUNS = new Set([
	"мама",
	"папа",
	"сестра",
	"жена",
	"подруга",
	"бабушка",
	"дедушка",
	"девушка",
	"дочка",
	"тётя",
	"тетя",
	"дядя",
	"аня",
	"таня",
	"маша",
	"оля",
	"ваня",
	"саша",
	"анна",
	"мария",
	"лена",
	"миша",
	"катя",
	"наташа",
	"света",
	"дима",
]);

function genitiveOf(noun: string): string {
	if (noun.endsWith("ия")) return `${noun.slice(0, -1)}и`;
	if (noun.endsWith("я")) return `${noun.slice(0, -1)}и`;
	return /[гкхжчшщ]а$/u.test(noun) ? `${noun.slice(0, -1)}и` : `${noun.slice(0, -1)}ы`;
}
function dativeOf(noun: string): string {
	if (noun.endsWith("ия")) return `${noun.slice(0, -1)}и`;
	return `${noun.slice(0, -1)}е`;
}
function instrumentalOf(noun: string): string {
	if (noun.endsWith("я")) return `${noun.slice(0, -1)}ей`;
	return /[жчшщц]а$/u.test(noun) ? `${noun.slice(0, -1)}ей` : `${noun.slice(0, -1)}ой`;
}

const CASE_FORM: Partial<Record<Case, (noun: string) => string>> = {
	genitive: genitiveOf,
	dative: dativeOf,
	instrumental: instrumentalOf,
	prepositional: dativeOf,
};

const ANIMATE_ACCUSATIVE: Record<string, string> = {
	брат: "брата",
	друг: "друга",
	отец: "отца",
	сын: "сына",
	муж: "мужа",
	врач: "врача",
	учитель: "учителя",
	мальчик: "мальчика",
	кот: "кота",
	пёс: "пса",
	сосед: "соседа",
	гость: "гостя",
	директор: "директора",
	студент: "студента",
	человек: "человека",
	ребёнок: "ребёнка",
	ребенок: "ребенка",
};
const FEMININE_ACCUSATIVE: Record<string, string> = {
	мама: "маму",
	папа: "папу",
	сестра: "сестру",
	жена: "жену",
	подруга: "подругу",
	бабушка: "бабушку",
	дедушка: "дедушку",
	девушка: "девушку",
	дядя: "дядю",
	тётя: "тётю",
	тетя: "тетю",
	собака: "собаку",
	кошка: "кошку",
};
const OBJECT_VERBS = new Set([
	"вижу",
	"видишь",
	"видим",
	"видите",
	"люблю",
	"любишь",
	"любим",
	"любите",
	"знаю",
	"знаешь",
	"знаем",
	"знаете",
	"жду",
	"ждёшь",
	"ждешь",
	"ждём",
	"ждем",
	"ждёте",
	"ждете",
	"слушаю",
	"слушаешь",
	"понимаю",
	"понимаешь",
	"помню",
	"помнишь",
	"ищу",
	"ищешь",
	"зову",
	"зовёшь",
	"спрашиваю",
	"встречаю",
	"встречаешь",
	"встречаем",
	"приглашаю",
	"приглашаешь",
	"приглашаем",
	"уважаю",
	"благодарю",
]);
const AFTER_OBJECT = new Set(
	"и а но в во на у с со к из от до для сегодня завтра вчера здесь там дома давно очень уже тоже каждый каждую каждое утром вечером днём сейчас".split(
		" ",
	),
);
const RECIPROCAL_TAIL = new Set(["друга", "другу", "другом", "о"]);

type Gender = "masculine" | "feminine" | "neuter";
const NOUN_GENDER: Record<string, Gender> = {};
for (const w of "брат отец папа дедушка дядя муж сын друг дом город стол телефон компьютер день учитель врач паспорт билет чай сок суп хлеб сыр класс урок вопрос ответ номер адрес ключ словарь рюкзак магазин банк офис кот".split(
	" ",
))
	NOUN_GENDER[w] = "masculine";
for (const w of "мама сестра бабушка тётя тетя жена дочь подруга мать машина книга школа работа квартира комната ночь семья вода еда улица страна сумка ручка тетрадь кошка собака девушка жизнь мечта любовь музыка погода".split(
	" ",
))
	NOUN_GENDER[w] = "feminine";
for (const w of "окно письмо место имя время молоко метро кафе море утро слово лето здание яблоко вино пиво такси радио кино мясо озеро".split(
	" ",
))
	NOUN_GENDER[w] = "neuter";

const DETERMINER: Record<string, { gender: Gender; lemma: string }> = {};
const DETERMINER_FORMS: Record<string, Record<Gender, string>> = {
	мой: { masculine: "мой", feminine: "моя", neuter: "моё" },
	твой: { masculine: "твой", feminine: "твоя", neuter: "твоё" },
	свой: { masculine: "свой", feminine: "своя", neuter: "своё" },
	наш: { masculine: "наш", feminine: "наша", neuter: "наше" },
	ваш: { masculine: "ваш", feminine: "ваша", neuter: "ваше" },
	этот: { masculine: "этот", feminine: "эта", neuter: "это" },
	тот: { masculine: "тот", feminine: "та", neuter: "то" },
	один: { masculine: "один", feminine: "одна", neuter: "одно" },
};
for (const [lemma, forms] of Object.entries(DETERMINER_FORMS)) {
	for (const [gender, form] of Object.entries(forms) as [Gender, string][]) {
		if (form === "это" || form === "то") continue;
		DETERMINER[form] = { gender, lemma };
	}
}
DETERMINER["мое"] = { gender: "neuter", lemma: "мой" };
DETERMINER["твое"] = { gender: "neuter", lemma: "твой" };
DETERMINER["свое"] = { gender: "neuter", lemma: "свой" };

// ─── Verbs ──────────────────────────────────────────────────────────────────

const NE_VERBS = new Set(
	"знаю знаешь знает знаем знаете знают знал знала знали хочу хочешь хочет хотим хотите хотят хотел хотела хотели могу можешь может можем можете могут мог могла могли был была было были будет буду будешь будем будете будут понимаю понимаешь понимает понимаем понял поняла поняли люблю любишь любит помню помнишь помнит умею умеешь умеет надо".split(
		" ",
	),
);

const PERFECTIVE_INFINITIVES = new Set(
	"купить сделать написать прочитать прочесть сказать позвонить прийти уйти приехать уехать начать закончить кончить дать взять понять помочь встретить поговорить посмотреть увидеть услышать приготовить выпить съесть поесть отдохнуть ответить спросить решить выучить забыть вспомнить открыть закрыть найти получить отправить показать рассказать вернуться остаться пойти поехать стать".split(
		" ",
	),
);
const BUDU = new Set(["буду", "будешь", "будет", "будем", "будете", "будут"]);
const BUDU_MODAL_BEFORE = new Set([
	"надо",
	"нужно",
	"можно",
	"нельзя",
	"необходимо",
	"придётся",
	"пора",
	"трудно",
	"легко",
	"сложно",
	"интересно",
	"приятно",
	"важно",
	"лучше",
	"хорошо",
	"полезно",
	"невозможно",
	"возможно",
]);
const NOT_PREDICATIVE = new Set(["оно", "это", "то", "кто", "его", "него", "всё", "все", "что-то", "кто-то"]);
const PHASE_VERB =
	/^(начал|начала|начали|начинаю|начинает|начинаем|начну|начнёт|начнем|начнём|закончил|закончила|закончили|заканчиваю|кончил|кончила|продолжаю|продолжает|продолжал|продолжала|перестал|перестала|перестали|стал|стала|стали|стану|станет)$/u;

const WANT_BEFORE_CHTOBY = new Set([
	"хочу",
	"хочешь",
	"хочет",
	"хотим",
	"хотите",
	"хотят",
	"хотел",
	"хотела",
	"хотели",
	"нужно",
	"надо",
	"прошу",
	"просил",
	"просила",
	"попросил",
	"попросила",
]);

export function checkRussian(text: string): RussianCheck {
	const clean = text.normalize("NFC");
	const matches = [...clean.matchAll(WORD)];
	const words = matches.map((m) => m[0]);
	const lower = words.map(bare);
	const gapAfter = matches.map((m, i) =>
		clean.slice(m.index + m[0].length, i + 1 < matches.length ? matches[i + 1]!.index : clean.length),
	);
	const joined = (i: number) => /^\s+$/u.test(gapAfter[i] ?? "");
	const clauseEndsAfter = (i: number) => i === words.length - 1 || /[.!?;:,–—)]/u.test(gapAfter[i]!);
	const issues: RussianIssue[] = [];
	const pair = (i: number) => `${words[i]} ${words[i + 1]}`;
	const predicativeBefore = (i: number) => {
		if (i === 0 || !joined(i - 1)) return false;
		const before = lower[i - 1]!;
		return BUDU_MODAL_BEFORE.has(before) || (/о$/u.test(before) && !NOT_PREDICATIVE.has(before));
	};

	for (let i = 0; i < words.length; i++) {
		const word = words[i]!;
		const w = lower[i]!;
		const hasCyrillic = /\p{Script=Cyrillic}/u.test(word);
		const hasLatin = /\p{Script=Latin}/u.test(word);
		if (hasCyrillic && hasLatin) {
			const mapped = [...word].map((ch) => (/\p{Script=Latin}/u.test(ch) ? (LATIN_TO_CYRILLIC[ch] ?? null) : ch));
			issues.push({
				rule: "mixed-script",
				found: word,
				fix: mapped.includes(null) ? undefined : mapped.join(""),
				why: "This word mixes Latin letters into Cyrillic; it looks right but no dictionary or search will find it.",
			});
			continue;
		}
		if (!hasCyrillic) continue;

		const hushing = w.match(HUSHING);
		if (hushing) {
			const fixed = w
				.replace(/([жшчщ])ы/gu, "$1и")
				.replace(/([чщ])([яю])/gu, (_, c: string, v: string) => c + HUSHING_FIX[v]);
			issues.push({
				rule: "hushing-spelling",
				found: word,
				fix: capitalized(fixed, word),
				why: "After ж, ш, ч and щ Russian writes и, not ы, and after ч and щ it writes а and у, not я and ю (жи, ши, ча, ща, чу, щу).",
			});
		}
		if (VELAR.test(w) && !VELAR_EXCEPTION.test(w)) {
			issues.push({
				rule: "velar-spelling",
				found: word,
				fix: capitalized(w.replace(/([гкх])ы/gu, "$1и"), word),
				why: "After г, к and х Russian writes и, never ы (книги, ноги, тихий).",
			});
		}

		if (!REFLEXIVE_EXCEPTIONS.has(w) && w.length >= 6) {
			const past = w.match(PAST_REFLEXIVE_AFTER_VOWEL);
			const present = w.match(PRESENT_REFLEXIVE_AFTER_VOWEL);
			const plural = PLURAL_REFLEXIVE_AFTER_VOWEL.test(w);
			if (past || present || plural) {
				issues.push({
					rule: "reflexive-ending",
					found: word,
					fix: capitalized(`${w.slice(0, -2)}сь`, word),
					why: "After a vowel the reflexive ending is -сь, not -ся (училась, занимаюсь, учитесь).",
				});
			}
		}
		if (w.length >= 4 && CONSONANT_SIS.test(w)) {
			issues.push({
				rule: "reflexive-ending",
				found: word,
				fix: capitalized(`${w.slice(0, -2)}ся`, word),
				why: "After a consonant the reflexive ending is -ся, not -сь (учится, вернулся, учиться).",
			});
		}
	}

	for (let i = 0; i < words.length - 1; i++) {
		if (!joined(i)) continue;
		const a = lower[i]!;
		const b = lower[i + 1]!;

		if (INFINITIVE_AFTER.has(a) && b.endsWith("тся")) {
			issues.push({
				rule: "tsya-tsa",
				found: pair(i),
				fix: `${words[i]} ${capitalized(`${b.slice(0, -3)}ться`, words[i + 1]!)}`,
				why: `After "${a}" the verb is an infinitive, which is written -ться (ask: что делать?).`,
			});
		} else if ((THIRD_PERSON_SUBJECT.has(a) && b.endsWith("ться")) || (DATIVE_PRONOUN.has(a) && b === "нравиться")) {
			issues.push({
				rule: "tsya-tsa",
				found: pair(i),
				fix: `${words[i]} ${capitalized(`${b.slice(0, -4)}тся`, words[i + 1]!)}`,
				why: "This is the third person present (что делает?), written -тся without ь; -ться is only the infinitive.",
			});
		}

		const vocal = VOCALIZED_BEFORE[a];
		if (vocal?.words.has(b)) {
			issues.push({
				rule: "vocalized-preposition",
				found: pair(i),
				fix: `${capitalized(vocal.full, words[i]!)} ${words[i + 1]}`,
				why: `Before "${b}" the preposition is written "${vocal.full}" (со мной, ко мне, обо мне, во всём).`,
			});
		} else if (a === "в" && V_BEFORE_CLUSTER.test(b) && !/^\p{Lu}{2}/u.test(words[i + 1]!)) {
			issues.push({
				rule: "vocalized-preposition",
				found: pair(i),
				fix: `${capitalized("во", words[i]!)} ${words[i + 1]}`,
				why: "Before в or ф followed by a consonant the preposition в is written во (во вторник, во Франции).",
			});
		} else if (a === "с" && S_BEFORE_CLUSTER.test(b)) {
			issues.push({
				rule: "vocalized-preposition",
				found: pair(i),
				fix: `${capitalized("со", words[i]!)} ${words[i + 1]}`,
				why: "Before с, з, ш or ж followed by a consonant the preposition с is written со (со стола, со звуком).",
			});
		} else if (a === "о" && O_BEFORE_VOWEL.test(b) && !CASES_OF_FORM.has(b) && !N_PRONOUN[b]) {
			issues.push({
				rule: "vocalized-preposition",
				found: pair(i),
				fix: `${capitalized("об", words[i]!)} ${words[i + 1]}`,
				why: "Before a vowel sound (а, и, о, у, э) the preposition о is written об (об этом, об Анне).",
			});
		}

		const governs = PREPOSITION_CASES[a];
		const pronoun = CASES_OF_FORM.get(b);
		const naHereYouGo = a === "на" && pronoun?.cases.has("dative");
		if (governs && pronoun && !naHereYouGo && !governs.some((c) => pronoun.cases.has(c))) {
			const wanted = governs[0]!;
			const form = PRONOUNS[pronoun.lemma]![wanted];
			const preposition = VOWEL_FORM_OF[form]?.[a] ?? a;
			issues.push({
				rule: "pronoun-case",
				found: pair(i),
				fix: `${capitalized(preposition, words[i]!)} ${form}`,
				why: `"${a}" takes the ${governs.join(" or ")}, and "${pronoun.lemma}" in the ${wanted} is "${form}".`,
			});
		}

		const possessiveToo = POSSESSIVE_PRONOUN.has(b) && !N_BEFORE_POSSESSIVE.has(a);
		if (governs && N_PRONOUN[b] && !possessiveToo && clauseEndsAfter(i + 1)) {
			issues.push({
				rule: "n-pronoun",
				found: pair(i),
				fix: `${words[i]} ${N_PRONOUN[b]}`,
				why: "After a preposition the pronouns он, она, они take н- (у него, к ней, с ними); without н- the word is the possessive, which needs a noun after it.",
			});
		}

		if (STATIC_VERBS.has(a) && b === "в" && i + 2 < words.length && joined(i + 1)) {
			const noun = lower[i + 2]!;
			if (
				noun.length >= 3 &&
				/[ую]$/u.test(noun) &&
				!/(ую|юю)$/u.test(noun) &&
				!V_PLUS_U_IS_RIGHT.has(noun) &&
				!CASES_OF_FORM.has(noun) &&
				!N_PRONOUN[noun]
			) {
				const fixed = noun.endsWith("ию") ? `${noun.slice(0, -1)}и` : `${noun.slice(0, -1)}е`;
				issues.push({
					rule: "location-case",
					found: `${words[i]} ${words[i + 1]} ${words[i + 2]}`,
					fix: `${words[i]} ${words[i + 1]} ${capitalized(fixed, words[i + 2]!)}`,
					why: `"${a}" says where something is (где?), so в takes the prepositional; the accusative after в answers куда?, where to.`,
				});
			}
		}

		if ((a === "в" || a === "во") && NA_PLACES[b]) {
			issues.push({
				rule: "na-place",
				found: pair(i),
				fix: capitalized(NA_PLACES[b]!, words[i]!),
				why: `"${b.replace(/[еуах]+$/u, "")}…" is one of the nouns that take на, not в (на улице, на остановке).`,
			});
		}

		if (
			(a === "к" || a === "ко") &&
			/[ая]$/u.test(b) &&
			!/(ая|яя)$/u.test(b) &&
			b.length >= 3 &&
			!CASES_OF_FORM.has(b)
		) {
			issues.push({
				rule: "k-dative",
				found: pair(i),
				fix: `${words[i]} ${capitalized(dativeOf(b), words[i + 1]!)}`,
				why: "к takes the dative: a noun in -а or -я ends in -е (к маме, к Тане), and one in -ия ends in -ии.",
			});
		} else if (governs?.length === 1 && PERSON_NOUNS.has(b)) {
			const wanted = governs[0]!;
			const build = CASE_FORM[wanted];
			if (build && a !== "к" && a !== "ко")
				issues.push({
					rule: "preposition-case",
					found: pair(i),
					fix: `${words[i]} ${capitalized(build(b), words[i + 1]!)}`,
					why: `"${a}" takes the ${wanted}, so "${b}" changes its ending.`,
				});
		} else if ((a === "с" || a === "со") && PERSON_NOUNS.has(b)) {
			issues.push({
				rule: "preposition-case",
				found: pair(i),
				fix: `${words[i]} ${capitalized(instrumentalOf(b), words[i + 1]!)}`,
				why: 'с meaning "with" takes the instrumental (с мамой, с сестрой, с Сашей).',
			});
		}

		if (OBJECT_VERBS.has(a)) {
			const next = lower[i + 2];
			const reciprocal = b === "друг" && next !== undefined && RECIPROCAL_TAIL.has(next);
			const nounEndsObject =
				!reciprocal && (clauseEndsAfter(i + 1) || (next !== undefined && joined(i + 1) && AFTER_OBJECT.has(next)));
			if (nounEndsObject && ANIMATE_ACCUSATIVE[b]) {
				issues.push({
					rule: "animate-accusative",
					found: pair(i),
					fix: `${words[i]} ${capitalized(ANIMATE_ACCUSATIVE[b]!, words[i + 1]!)}`,
					why: "A masculine animate noun as the object takes the accusative, which looks like the genitive (вижу брата, жду друга).",
				});
			} else if (nounEndsObject && FEMININE_ACCUSATIVE[b]) {
				issues.push({
					rule: "animate-accusative",
					found: pair(i),
					fix: `${words[i]} ${capitalized(FEMININE_ACCUSATIVE[b]!, words[i + 1]!)}`,
					why: "A noun in -а or -я as the object takes the accusative -у or -ю (вижу маму, люблю папу).",
				});
			}
		}

		const determiner = DETERMINER[a];
		const gender = NOUN_GENDER[b];
		if (determiner && gender && determiner.gender !== gender) {
			const form = DETERMINER_FORMS[determiner.lemma]![gender];
			issues.push({
				rule: "gender-agreement",
				found: pair(i),
				fix: `${capitalized(form, words[i]!)} ${words[i + 1]}`,
				why: `"${b}" is ${gender}, so the word before it is "${form}"${b === "папа" || b === "дедушка" || b === "дядя" ? "; nouns for men in -а are still masculine" : ""}.`,
			});
		}

		if (BUDU.has(a) && PERFECTIVE_INFINITIVES.has(b) && !predicativeBefore(i)) {
			issues.push({
				rule: "budu-perfective",
				found: pair(i),
				why: `"${a}" builds the future only with an imperfective infinitive; "${b}" is perfective, and its own present form is already the future (куплю, not буду купить).`,
			});
		}
		if (PHASE_VERB.test(a) && PERFECTIVE_INFINITIVES.has(b)) {
			issues.push({
				rule: "phase-perfective",
				found: pair(i),
				why: `Verbs of beginning, continuing and stopping take an imperfective infinitive; "${b}" is perfective (начал читать, not начал прочитать).`,
			});
		}

		if (
			a === "что" &&
			b === "бы" &&
			i > 0 &&
			WANT_BEFORE_CHTOBY.has(lower[i - 1]!) &&
			/^\s*,\s*$/u.test(gapAfter[i - 1]!)
		) {
			issues.push({
				rule: "chtoby",
				found: pair(i),
				fix: capitalized("чтобы", words[i]!),
				why: 'After a verb of wanting or asking, the conjunction "so that" is one word: чтобы (хочу, чтобы ты пришёл).',
			});
		}
		if (
			a === "чтобы" &&
			b === "ты" &&
			i + 2 < words.length &&
			joined(i + 1) &&
			/(ешь|ёшь|ишь)$/u.test(lower[i + 2]!) &&
			lower[i + 2] !== "лишь"
		) {
			issues.push({
				rule: "chtoby",
				found: `${words[i]} ${words[i + 1]} ${words[i + 2]}`,
				why: "чтобы with its own subject takes the past tense form (чтобы ты пришёл, чтобы ты знал), never the present.",
			});
		}
	}

	for (let i = 0; i < words.length; i++) {
		const w = lower[i]!;
		if (w.startsWith("не") && NE_VERBS.has(w.slice(2))) {
			issues.push({
				rule: "ne-separate",
				found: words[i]!,
				fix: `${capitalized("не", words[i]!)} ${w.slice(2)}`,
				why: "не is written apart from a verb (не знаю, не был).",
			});
		}
		if (w === "потомучто") {
			issues.push({
				rule: "potomu-chto",
				found: words[i]!,
				fix: capitalized("потому что", words[i]!),
				why: '"Because" is two words: потому что.',
			});
		}
	}
	for (const m of clean.matchAll(/(?<!\p{L})(потому)-(что)(?!\p{L})/giu)) {
		issues.push({
			rule: "potomu-chto",
			found: m[0],
			fix: `${m[1]} ${m[2]}`,
			why: '"Because" is two words with no hyphen: потому что.',
		});
	}
	for (const m of clean.matchAll(/(?<!\p{L})для\s+того\s*,?\s*что\s+бы(?!\p{L})/giu)) {
		issues.push({
			rule: "chtoby",
			found: m[0],
			fix: m[0].replace(/что\s+бы$/u, "чтобы"),
			why: '"In order to" is для того чтобы, with чтобы as one word.',
		});
	}

	return { verified: false, issues };
}
