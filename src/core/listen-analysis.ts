/**
 * Listening trends (2026-11-03): what the Listen task's log says
 * about why sentences were missed, and whether that is changing. Pure and
 * browser-safe, no model call: the page shows it from the saved snapshot, and
 * the guide may read it later.
 *
 * A typed sentence (dictation) is compared with the sentence that was played,
 * word by word, and every difference is given one cause:
 *
 *   - a word the learner had not met (the sentence's one stretch word) is a gap in
 *     vocabulary, whatever the difference looks like;
 *   - the rest are words the learner is counted as knowing, so a difference there is
 *     something else: a sound not caught (vowel length, ľ ň ď ť, š ž č, d/t b/p z/s),
 *     a short word dropped (v, z, s, sa, si), a different word heard, the wrong
 *     ending on the right word (grammar, not hearing), i for y, e for ä or a
 *     consonant written as it sounds (spelling), or a one-letter slip (typing).
 *
 * A sentence typed with no marks at all is read without its marks: the learner
 * is not typing them, so a missing dĺžeň there says nothing about the ear. A
 * sentence typed after its text was shown is copied, not heard, and is not read.
 *
 * Picked meanings say whether the sentence was understood and not why, so they
 * count toward accuracy and effort but have no cause. Only the sessions from
 * 2026-11-03 on log the stretch word as it stood in the sentence; an older typed
 * miss cannot be told from a new word and is kept out of the causes.
 *
 * Nothing is called from a handful of sentences (docs/research/listening-trends.md,
 * "How much is enough"): the causes wait for LISTEN_MIN_TYPED read sentences over
 * LISTEN_MIN_SESSIONS sessions, a cause is listed from CAUSE_MIN_SENTENCES sentences
 * in CAUSE_MIN_SESSIONS sessions, and a trend needs enough sentences and expected
 * misses in both windows and must survive Holm's correction across every cause
 * tested, because a dozen tests at 5% each would call one change by chance about
 * half the time.
 */

import { countSyllables } from "./pace.ts";
import { TREND_DAYS, TREND_Z, wilson, type Trend } from "./mistakes.ts";

export type ListenCause =
	| "new-word"
	| "length"
	| "diphthong"
	| "palatal"
	| "hushing"
	| "voicing"
	| "small-word"
	| "word-missed"
	| "extra-word"
	| "mishear"
	| "ending"
	| "spelling"
	| "assimilation"
	| "reduction"
	| "soft-sign"
	| "quantity"
	| "vowel"
	| "slip";

/** The larger reading of a cause: what kind of trouble it is. */
export type ListenKind = "vocabulary" | "hearing" | "grammar" | "spelling" | "typing";

export const LISTEN_CAUSES: Record<ListenCause, { label: string; kind: ListenKind; line: string }> = {
	"new-word": {
		label: "A word you had not met",
		kind: "vocabulary",
		line: "The sentence's one new word. It is in your review deck now.",
	},
	length: {
		label: "Long and short vowels",
		kind: "hearing",
		line: "á, é, í, ó, ú, ý, ŕ, ĺ heard as short, or the reverse: the length is the part that is easy to miss.",
	},
	diphthong: {
		label: "ô against o",
		kind: "hearing",
		line: "ô is a diphthong, said roughly like uo, not a long o: it was heard, or typed, as a plain o.",
	},
	palatal: {
		label: "Soft ľ ň ď ť",
		kind: "hearing",
		line: "A soft consonant heard as a hard one (l, n, d, t), or the reverse.",
	},
	hushing: {
		label: "š ž č against s z c",
		kind: "hearing",
		line: "A hushing sound heard as the plain one, or the reverse.",
	},
	voicing: {
		label: "Voiced and unvoiced",
		kind: "hearing",
		line: "d and t, b and p, z and s, g and k, v and f, h and ch: the same sound with and without voice.",
	},
	"small-word": {
		label: "Short words dropped",
		kind: "hearing",
		line: "v, z, s, k, sa, si, je and the like are quick and unstressed, so they vanish.",
	},
	"word-missed": { label: "A word not caught", kind: "hearing", line: "A word you know that did not register at all." },
	"extra-word": { label: "A word added", kind: "hearing", line: "A word written that was not said." },
	mishear: {
		label: "A different word heard",
		kind: "hearing",
		line: "A known word heard as another word: the sounds ran together.",
	},
	ending: {
		label: "The right word, the wrong ending",
		kind: "grammar",
		line: "You caught the word and not its case or person ending: grammar, more than hearing.",
	},
	spelling: {
		label: "i and y, e and ä",
		kind: "spelling",
		line: "i and y sound the same in Slovak, and ä is said like e, so this is spelling, not ear.",
	},
	assimilation: {
		label: "Written as it sounds",
		kind: "spelling",
		line: "A consonant takes the voice of the next one, and loses it at the end of a word (had sounds like hat, v škole like fškole): the ear was right, the spelling rule is the gap.",
	},
	reduction: {
		label: "Unstressed o and e",
		kind: "spelling",
		line: "Russian o is said like a, and e or я like i, when the syllable is not stressed (хорошо sounds like харашо): the ear was right, the spelling is the gap.",
	},
	"soft-sign": {
		label: "The soft sign",
		kind: "hearing",
		line: "ь or ъ left out or added: the sign has no sound of its own, only the softness of the consonant before it.",
	},
	quantity: {
		label: "Short, long and overlong",
		kind: "hearing",
		line: "Estonian sounds come in three lengths (koli, kooli; tuli, tulli), and b d g are the short p t k: the length is the part that is easy to miss.",
	},
	vowel: {
		label: "õ ä ö ü against a o u e",
		kind: "hearing",
		line: "One of the Estonian front or middle vowels heard as a plain one, or the reverse.",
	},
	slip: {
		label: "A one-letter slip",
		kind: "typing",
		line: "One letter off in a way that sounds the same: usually a typing slip, not a hearing one.",
	},
};

export const LISTEN_KIND_LABEL: Record<ListenKind, string> = {
	vocabulary: "Vocabulary",
	hearing: "Hearing",
	grammar: "Grammar",
	spelling: "Spelling",
	typing: "Typing",
};

/** The part of a logged Listen session this reads. */
export interface LoggedListen {
	at: string;
	mode: string;
	reps: Array<{
		kind: string;
		sentence: string;
		given: string;
		verdict: "exact" | "accents" | "wrong";
		ms?: number;
		heardMs?: number;
		replays?: number;
		peeked?: boolean;
		/** The words the learner had not met, as they stand in the sentence. */
		stretch?: string[];
	}>;
}

/** One difference between what was played and what was typed. */
interface WordError {
	cause: ListenCause;
	/** The word that was said ("" for a word added). */
	target: string;
	/** The word that was typed ("" for a word dropped). */
	given: string;
	/** Where in the words played the difference is (for a word added, where it came in). */
	at: number;
}

export interface CauseTrend {
	cause: ListenCause;
	kind: ListenKind;
	/** Words this went wrong, all time. */
	count: number;
	/** Per 100 typed sentences, in the last TREND_DAYS days and before them (null without enough sentences). */
	recent: number | null;
	earlier: number | null;
	/** "better" is fewer than before; "steady" is no change past chance, which is not the same as no change. */
	trend: Trend;
}

export interface ListenMiss {
	at: string;
	sentence: string;
	given: string;
	errors: WordError[];
}

/** Something the figures show that no single one of them says: found by a test stricter than the trends' (INSIGHT_Z), so a handful of sentences never produces one. */
export interface ListenInsight {
	id: "ends" | "start" | "spillover" | "warm-up" | "tiring" | "repeat";
	title: string;
	/** One plain sentence, with the figures. */
	line: string;
}

/** A word that goes wrong again and again, across sessions. */
export interface RepeatedWord {
	word: string;
	/** Sentences read that had it, and how many of them it went wrong in. */
	appeared: number;
	missed: number;
	sessions: number;
	/** What was typed in its place, most common first. */
	typedAs: string[];
}

export interface ListenWeek {
	week: string;
	reps: number;
	right: number;
	/** Too few sentences for the week's share to mean much. */
	few: boolean;
}

export interface ListenAnalysis {
	/** Sentences in the log, and how many of them were typed. */
	sentences: number;
	typed: number;
	/** Sessions and the days they cover. */
	sessions: number;
	from: string | null;
	to: string | null;
	/** Typed correctly: the share that went exactly right, with its likely range. */
	right: number;
	range: { low: number; high: number } | null;
	/** Typed sentences read for causes, those with at least one difference, and the sessions they came from. */
	readable: number;
	read: number;
	readSessions: number;
	weeks: ListenWeek[];
	/** Most common first, only those seen often enough to list. */
	causes: CauseTrend[];
	/** Differences whose cause was seen too seldom to list. */
	rare: number;
	/** How much of the trouble is each kind, of all the differences read. */
	kinds: Array<{ kind: ListenKind; label: string; count: number; share: number }>;
	/** Effort: plays after the first, and how often the text was shown first, last window against before. */
	replays: { recent: number | null; earlier: number | null };
	peeked: { recent: number | null; earlier: number | null };
	/** Accuracy by how fast the clip was spoken, when each group has enough sentences. */
	pace: {
		slow: { reps: number; right: number };
		fast: { reps: number; right: number };
		slowBelow: number;
		fastAbove: number;
		fastHarder: boolean;
	} | null;
	/** Accuracy by place in a session: the first half against the second. Null without enough sentences in each. */
	session: { first: { reps: number; right: number }; second: { reps: number; right: number }; tiring: boolean } | null;
	/** Accuracy by sentence length: short (up to SHORT_WORDS words) against long (LONG_WORDS and up). Null without enough in each. */
	length: { short: { reps: number; right: number }; long: { reps: number; right: number }; longHarder: boolean } | null;
	/** The last weeks, each with the typed sentences read and how many had each cause: the series the deep read follows (the page shows the two-window trend). */
	causeWeeks: Array<{ week: string; read: number; causes: Partial<Record<ListenCause, number>> }>;
	/** What the figures show together that none shows alone (ListenInsight); empty until a test far stricter than the trends' passes. */
	insights: ListenInsight[];
	/** Words that go wrong again and again, worst first. */
	repeats: RepeatedWord[];
	/** The latest typed misses, newest first. */
	misses: ListenMiss[];
	/** Enough typed sentences for the causes and trends to be read as more than chance. */
	ready: boolean;
}

/** Typed sentences read, sentences with a miss among them, and sessions they span,
 *  before any cause is shown: at 15% a cause's likely range over 50 sentences is
 *  about 7% to 28%, wide but past a guess, and three sessions keep one bad day
 *  from being the whole story. */
export const LISTEN_MIN_TYPED = 50;
export const LISTEN_MIN_MISSED = 15;
export const LISTEN_MIN_SESSIONS = 3;
/** A cause is listed once it has turned up in this many sentences over this many sessions. */
export const CAUSE_MIN_SENTENCES = 4;
const CAUSE_MIN_SESSIONS = 2;
/** Each window of a cause's trend needs this many read sentences from this many
 *  sessions, and five expected sentences with the cause and five without (the
 *  usual floor for the normal approximation behind the z-test). */
const CAUSE_TREND_MIN_SENTENCES = 30;
const CAUSE_TREND_MIN_SESSIONS = 3;
const MIN_EXPECTED = 5;
/** Family-wise error across all the causes tested at once (Holm). */
const TREND_ALPHA = 0.05;
/** Sentences each pace group needs before the two are compared. */
const PACE_MIN_REPS = 20;
/** Sentences each window needs before effort is compared. */
const EFFORT_MIN_REPS = 30;
/** A week with fewer sentences is shown without its share. */
const WEEK_MIN_REPS = 10;
/** Sentences each half of a session, and each length group, needs before the two are compared. */
export const CUT_MIN_REPS = 30;
/** Words: a short sentence has up to this many, a long one this many or more. */
const SHORT_WORDS = 6;
const LONG_WORDS = 9;
/** An insight needs a z of this much: a 1% two-sided test, because five are looked for at once (Bonferroni from 5%). */
const INSIGHT_Z = 2.58;
/** Differences needed before the place of a miss in its sentence is read. */
const ENDS_MIN_DIFFS = 40;
/** A word is "repeated" when it was in this many sentences read, went wrong in this many, in this many sessions, at this share or more. */
const REPEAT_MIN_APPEARED = 4;
const REPEAT_MIN_MISSED = 3;
const REPEAT_MIN_SESSIONS = 2;
const REPEAT_RATE = 0.4;
const REPEATS_KEPT = 5;
/** Syllables a second below and above which a clip counts as slow or fast (the slovak.wiki clips run 2.3 to 5.4). */
const SLOW_PACE = 3.5;
const FAST_PACE = 4.6;
const MISSES_KEPT = 8;
const WEEKS_KEPT = 8;

const DAY_MS = 86_400_000;

// ─── Reading one typed sentence ─────────────────────────────────────────────

const PALATAL = new Set(["ľ", "ň", "ď", "ť"]);
const HUSHING = new Set(["š", "ž", "č"]);
/** Pairs that differ only in voice (after the accents are folded). "χ" stands in for the two letters "ch" so the pair is one character long. */
const VOICING: Array<[string, string]> = [
	["b", "p"],
	["d", "t"],
	["g", "k"],
	["z", "s"],
	["v", "f"],
	["h", "χ"],
];
const joinCh = (s: string) => s.replace(/ch/g, "χ");
const SMALL_WORDS = new Set([
	"a",
	"i",
	"k",
	"o",
	"s",
	"u",
	"v",
	"z",
	"na",
	"do",
	"po",
	"od",
	"za",
	"sa",
	"si",
	"je",
	"to",
	"by",
	"že",
	"aj",
	"ma",
	"mi",
	"ti",
	"som",
	"si",
	"sme",
	"ste",
	"so",
	"zo",
	"ku",
	"vo",
	"ho",
	"ju",
	"ich",
]);

const RUSSIAN_SMALL_WORDS = new Set(
	"в во на с со к ко у о об и а но не ни же ли бы по за из от до я ты он мы вы то".split(" "),
);
const ESTONIAN_SMALL_WORDS = new Set("ei ja on ka et kas ma sa ta me te nad see nii ju siis ole".split(" "));

/** Case and person endings, without their marks: two forms of one word
 *  that differ only past a shared stem in these are a grammar slip. */
const ENDINGS: Record<ListenLanguage, ReadonlySet<string>> = {
	sk: new Set(
		"|a|e|i|o|u|y|ov|om|ou|ach|ami|och|ej|eho|emu|ho|mu|m|s|me|te|ia|ie|iu|l|la|lo|li|ych|ym|ymi|t".split("|"),
	),
	ru: new Set(
		"|а|я|у|ю|о|е|и|ы|й|ь|ой|ей|ий|ый|ая|яя|ое|ее|ую|юю|ом|ем|ам|ям|ах|ях|ами|ями|ов|ев|ого|его|ому|ему|ым|им|ых|их|ешь|ет|ете|ут|ют|ит|ишь|ите|ат|ят|ал|ала|ало|али|ла|ло|ли|л|ть".split(
			"|",
		),
	),
	et: new Set(
		"|a|e|i|u|t|d|s|l|n|b|st|sse|le|lt|lla|ga|ta|na|ni|ks|de|te|id|sid|ud|tud|me|vad|sin|si|ime|ite|ti|ma|mas|mast|maks|da|il|ilt|isse|is|ist".split(
			"|",
		),
	),
};

const RUSSIAN_VOICING: Array<[string, string]> = [
	["б", "п"],
	["д", "т"],
	["г", "к"],
	["з", "с"],
	["в", "ф"],
	["ж", "ш"],
];
const RUSSIAN_VOWELS = new Set([..."аеёиоуыэюя"]);
const ESTONIAN_VOWELS = new Set([..."aeiouõäöü"]);
const ESTONIAN_MARKED = new Set([..."õäöü"]);

/** The rules a sentence is read by. */
export type ListenLanguage = "sk" | "ru" | "et";

const ESTONIAN_HINT = /(?<!\p{L})(?:ei|see|kas|mis|kus|olen|oled|lähen|tänan|aitäh|väga|hea)(?!\p{L})/iu;

/** The course's language, or for a log that does not say, a guess from the
 *  sentence: Cyrillic is Russian, õ ö ü or a common Estonian word is
 *  Estonian, anything else is read by the Slovak rules. */
export function listenLanguage(sentence: string, tag?: string): ListenLanguage {
	const code = (tag ?? "").slice(0, 2).toLowerCase();
	if (code === "ru" || code === "et") return code;
	if (code) return "sk";
	if (/\p{Script=Cyrillic}/u.test(sentence)) return "ru";
	if (/[õöü]/iu.test(sentence) || ESTONIAN_HINT.test(sentence)) return "et";
	return "sk";
}

function fold(s: string): string {
	return s.normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

const hasMarks = (s: string) => fold(s) !== s.normalize("NFD");
const VOWELS = new Set(["a", "e", "i", "o", "u", "y"]);

/** ё is written as е in most Russian print and a dictionary adds stress
 *  marks (U+0301, U+0300): neither is something the ear decides. */
const plainRussian = (s: string) => s.replace(/ё/g, "е");
const withoutStress = (s: string) => s.normalize("NFC").replace(/[̀́]/g, "");

/** Same length, every difference a pair `pair` accepts. */
function differsOnlyBy(
	target: string,
	given: string,
	pair: (t: string, g: string, at: number) => boolean,
): Array<readonly [string, string, number]> | null {
	const t = [...target];
	const g = [...given];
	if (t.length !== g.length) return null;
	const diff = t.map((c, i) => [c, g[i]!, i] as const).filter(([a, b]) => a !== b);
	return diff.length > 0 && diff.every(([a, b, i]) => pair(a, b, i)) ? diff : null;
}

/** The longest start two words share, and what is left of each. */
function splitAtStem(a: string, b: string): { stem: number; aTail: string; bTail: string } {
	let stem = 0;
	while (stem < a.length && stem < b.length && a[stem] === b[stem]) stem++;
	return { stem, aTail: a.slice(stem), bTail: b.slice(stem) };
}

/** `longer` is `shorter` with one letter typed twice (tom as tomm). */
function isKeyRepeat(shorter: string, longer: string): boolean {
	if (longer.length !== shorter.length + 1) return false;
	for (let i = 1; i < longer.length; i++)
		if (longer[i] === longer[i - 1] && longer.slice(0, i) + longer.slice(i + 1) === shorter) return true;
	return false;
}

/** The right stem with another ending, or a slip or a different word. */
function endingOrSlip(target: string, given: string, lang: ListenLanguage): ListenCause {
	// Russian й is its own letter, not и with a mark.
	const bare = (s: string) => (lang === "ru" ? s.normalize("NFC") : fold(s).normalize("NFC"));
	const ft = bare(target);
	const fg = bare(given);
	const { stem, aTail, bTail } = splitAtStem(ft, fg);
	if (isKeyRepeat(ft, fg) || isKeyRepeat(fg, ft)) return "slip";
	const endings = ENDINGS[lang];
	if (stem >= 2 && Math.min(ft.length, fg.length) >= 3 && endings.has(aTail) && endings.has(bTail)) return "ending";
	const distance = editDistance(ft, fg);
	// A longer stem with a two-letter change past it (sõber, sõbra) is a stem change, not a typo.
	const longStem = stem >= Math.max(3, Math.min(ft.length, fg.length) - 2) && ft.length >= 4 && fg.length >= 4;
	if (longStem && distance > 1) return "ending";
	return distance <= 1 ? "slip" : "mishear";
}

const SLOVAK_DIPHTHONGS: Array<[string, string[]]> = [
	["ie", ["e", "i"]],
	["ia", ["a", "i"]],
	["iu", ["u", "i"]],
	["ô", ["o", "u"]],
];

/** ie ia iu ô heard as one plain vowel (chlieb as chleb or chlib). */
function isDiphthongSlip(target: string, given: string): boolean {
	const fg = fold(given);
	const ft = fold(target);
	const reduced = (word: string) =>
		SLOVAK_DIPHTHONGS.flatMap(([d, plain]) => {
			const out: string[] = [];
			for (let at = word.indexOf(d); at >= 0; at = word.indexOf(d, at + 1))
				for (const p of plain) out.push(fold(word.slice(0, at) + p + word.slice(at + d.length)));
			return out;
		});
	return reduced(target).includes(fg) || reduced(given).includes(ft);
}

function russianCause(target: string, given: string): ListenCause {
	if (target.replace(/[ьъ]/g, "") === given.replace(/[ьъ]/g, "")) return "soft-sign";
	const last = [...target].length - 1;
	const reduced = (a: string, b: string, at: number) =>
		at !== last && ((a === "о" && b === "а") || (a === "а" && b === "о") || ("еия".includes(a) && "еия".includes(b)));
	if (differsOnlyBy(target, given, reduced)) return "reduction";
	// г is said as в in the endings -ого, -его and in сегодня.
	if (target.replace(/([ое])го(?=$|дня)/g, "$1во") === given) return "assimilation";
	const voicing = differsOnlyBy(target, given, (a, b) =>
		RUSSIAN_VOICING.some(([x, y]) => (a === x && b === y) || (a === y && b === x)),
	);
	if (voicing) {
		const t = [...target];
		const assimilated = voicing.every(([, , i]) => i === t.length - 1 || !RUSSIAN_VOWELS.has(t[i + 1]!));
		return assimilated ? "assimilation" : "voicing";
	}
	return endingOrSlip(target, given, "ru");
}

/** Estonian stops b d g are the short grade of p t k, and a doubled letter
 *  is the long one: one sound heard at another length. */
const estonianQuantity = (s: string) =>
	s
		.replace(/b/g, "p")
		.replace(/d/g, "t")
		.replace(/g/g, "k")
		.replace(/(.)\1+/gu, "$1");

function estonianCause(target: string, given: string): ListenCause {
	if (estonianQuantity(target) === estonianQuantity(given)) return "quantity";
	const vowel = differsOnlyBy(
		target,
		given,
		(a, b) => ESTONIAN_VOWELS.has(a) && ESTONIAN_VOWELS.has(b) && (ESTONIAN_MARKED.has(a) || ESTONIAN_MARKED.has(b)),
	);
	if (vowel) return "vowel";
	return endingOrSlip(target, given, "et");
}

/** The words of a sentence as the ear takes them. An apostrophe inside a word
 *  is part of it (d'alej is one word, typed as dalej or d'alej); anything else
 *  that is not a letter or a digit separates words (dve-tri is two). Every
 *  consumer that pairs a typed word with a played one counts words this way,
 *  so a mark and the word it belongs to are always the same index. */
const WORD_SPAN = /[\p{L}\p{N}]+(?:['’ʼ][\p{L}\p{N}]+)*/gu;

/** Each word of the sentence as written (for display) and as compared (lower-case, no apostrophe). */
export function sentenceWordSpans(text: string): Array<{ text: string; word: string }> {
	return [...text.normalize("NFC").matchAll(WORD_SPAN)].map((m) => ({
		text: m[0],
		word: m[0].replace(/['’ʼ]/g, "").toLowerCase(),
	}));
}

export interface HeardPiece {
	text: string;
	newWord: boolean;
	mark?: "missed" | "almost";
	/** What was typed in place of a marked word. */
	given?: string;
}

const HYPHENATED_WORD = /\p{L}+(?:[-'’]\p{L}+)*/gu;

export function heardPieces(
	sentence: string,
	opts: {
		newWords?: readonly string[];
		marks?: ReadonlyArray<{ caught: boolean; almost: boolean; given?: string }>;
		tag?: string;
	} = {},
): HeardPiece[] {
	const text = sentence.normalize("NFC");
	const wanted = new Set((opts.newWords ?? []).map((w) => w.normalize("NFC").toLocaleLowerCase(opts.tag)));
	const newRanges = [...text.matchAll(HYPHENATED_WORD)]
		.filter((m) => wanted.has(m[0].toLocaleLowerCase(opts.tag)))
		.map((m) => [m.index, m.index + m[0].length] as const);
	const isNew = (at: number) => newRanges.some(([from, to]) => at >= from && at < to);
	const pieces: HeardPiece[] = [];
	let at = 0;
	[...text.matchAll(WORD_SPAN)].forEach((m, i) => {
		if (m.index > at) pieces.push({ text: text.slice(at, m.index), newWord: isNew(at) });
		const mark = opts.marks?.[i];
		pieces.push({
			text: m[0],
			newWord: isNew(m.index),
			...(mark && !mark.caught
				? {
						mark: mark.almost ? ("almost" as const) : ("missed" as const),
						...(mark.given ? { given: mark.given } : {}),
					}
				: {}),
		});
		at = m.index + m[0].length;
	});
	if (at < text.length) pieces.push({ text: text.slice(at), newWord: false });
	return pieces;
}

/** Words of a sentence, lower-cased, without punctuation. */
export function listenWords(text: string): string[] {
	return sentenceWordSpans(text).map((s) => s.word);
}

function editDistance(a: string, b: string): number {
	const m = a.length;
	const n = b.length;
	let prev = Array.from({ length: n + 1 }, (_, j) => j);
	for (let i = 1; i <= m; i++) {
		const cur = [i];
		for (let j = 1; j <= n; j++)
			cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
		prev = cur;
	}
	return prev[n]!;
}

type Op = { op: "match" | "sub" | "del" | "ins"; target?: string; given?: string };

/** The cheapest way from the played words to the typed ones: a similar word is a substitution, never a drop and an add. */
export function alignWords(target: string[], given: string[]): Op[] {
	const n = target.length;
	const m = given.length;
	const cost = (t: string, g: string) =>
		t === g
			? 0
			: Math.min(1, editDistance(fold(t), fold(g)) / Math.max(t.length, g.length) + (fold(t) === fold(g) ? 0 : 0.05));
	const d: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
	for (let i = 1; i <= n; i++) d[i]![0] = i;
	for (let j = 1; j <= m; j++) d[0]![j] = j;
	for (let i = 1; i <= n; i++)
		for (let j = 1; j <= m; j++)
			d[i]![j] = Math.min(
				d[i - 1]![j]! + 1,
				d[i]![j - 1]! + 1,
				d[i - 1]![j - 1]! + cost(target[i - 1]!, given[j - 1]!),
			);
	const ops: Op[] = [];
	let i = n;
	let j = m;
	while (i > 0 || j > 0) {
		if (i > 0 && j > 0 && Math.abs(d[i]![j]! - (d[i - 1]![j - 1]! + cost(target[i - 1]!, given[j - 1]!))) < 1e-9) {
			ops.push({ op: target[i - 1] === given[j - 1] ? "match" : "sub", target: target[i - 1], given: given[j - 1] });
			i--;
			j--;
		} else if (i > 0 && Math.abs(d[i]![j]! - (d[i - 1]![j]! + 1)) < 1e-9) {
			ops.push({ op: "del", target: target[i - 1] });
			i--;
		} else {
			ops.push({ op: "ins", given: given[j - 1] });
			j--;
		}
	}
	return ops.reverse();
}

/** Why one word was typed as another. */
export function causeOfSub(
	target: string,
	given: string,
	stretch: ReadonlySet<string>,
	lang: ListenLanguage = "sk",
): ListenCause {
	if (stretch.has(target)) return "new-word";
	if (lang === "ru") return russianCause(target, given);
	if (lang === "et") return estonianCause(target, given);
	const ft = fold(target);
	const fg = fold(given);
	// ä is said like e, so e for ä is spelling; nothing in the sound tells the two apart.
	if (target.includes("ä") && fold(target.replace(/ä/g, "e")) === fg) return "spelling";
	if (given.includes("ä") && fold(given.replace(/ä/g, "e")) === ft) return "spelling";
	if (ft === fg) {
		// Same letters, different marks: which mark?
		for (let i = 0; i < target.length; i++) {
			const t = target[i]!;
			const g = given[i];
			if (t === g) continue;
			if (PALATAL.has(t) || (g && PALATAL.has(g))) return "palatal";
			if (HUSHING.has(t) || (g && HUSHING.has(g))) return "hushing";
			if (t === "ä" || g === "ä") return "spelling";
			// ô is a diphthong, not a long o, so it is not a length mark.
			if (t === "ô" || g === "ô") return "diphthong";
			return "length";
		}
		return "length";
	}
	if (ft.replace(/y/g, "i") === fg.replace(/y/g, "i")) return "spelling";
	const vt = joinCh(ft);
	const vg = joinCh(fg);
	if (vt.length === vg.length) {
		const diff = [...vt].map((c, i) => [c, vg[i]!, i] as const).filter(([a, b]) => a !== b);
		if (
			diff.length > 0 &&
			diff.every(([a, b]) => VOICING.some(([x, y]) => (a === x && b === y) || (a === y && b === x)))
		) {
			// At the end of a word or before another consonant the letter is said with its neighbor's voice, so it was heard right.
			const assimilated = diff.every(([, , i]) => i === vt.length - 1 || !VOWELS.has(vt[i + 1]!));
			return assimilated ? "assimilation" : "voicing";
		}
	}
	if (isDiphthongSlip(target, given)) return "diphthong";
	return endingOrSlip(target, given, "sk");
}

const SMALL_WORDS_BY_LANGUAGE: Record<ListenLanguage, ReadonlySet<string>> = {
	sk: SMALL_WORDS,
	ru: RUSSIAN_SMALL_WORDS,
	et: ESTONIAN_SMALL_WORDS,
};

/** Every difference between the sentence played and the one typed. A sentence
 *  typed with no marks at all is compared without them; Russian й is a
 *  letter of its own, so it is never folded away. */
export function readTyped(sentence: string, given: string, stretch: readonly string[] = [], tag?: string): WordError[] {
	const lang = listenLanguage(sentence, tag);
	const plain = (s: string) => (lang === "ru" ? plainRussian(withoutStress(s)) : s);
	const known = new Set(stretch.map((w) => plain(w.normalize("NFC")).toLowerCase()));
	const marks = lang === "ru" || hasMarks(given);
	const errors: WordError[] = [];
	let at = 0;
	for (const o of alignWords(listenWords(plain(sentence)), listenWords(plain(given)))) {
		if (o.op === "ins") {
			errors.push({ cause: "extra-word", target: "", given: o.given!, at });
			continue;
		}
		const here = at++;
		if (o.op === "match") continue;
		if (o.op === "sub" && !marks && fold(o.target!) === fold(o.given!)) continue;
		if (o.op === "sub")
			errors.push({
				cause: causeOfSub(o.target!, o.given!, known, lang),
				target: o.target!,
				given: o.given!,
				at: here,
			});
		else
			errors.push({
				cause: known.has(o.target!)
					? "new-word"
					: SMALL_WORDS_BY_LANGUAGE[lang].has(o.target!)
						? "small-word"
						: "word-missed",
				target: o.target!,
				given: "",
				at: here,
			});
	}
	return errors;
}

// ─── What the figures show together ─────────────────────────────────────────

type Counted = {
	session: number;
	words: number;
	stretchN: number;
	errors: WordError[] | null;
	sentence: string;
	half: 0 | 1 | null;
};

/** z of `hits` of `n` against a share `p0` expected by chance alone. */
function oneProportionZ(hits: number, n: number, p0: number): number {
	if (n === 0 || p0 <= 0 || p0 >= 1) return 0;
	return (hits / n - p0) / Math.sqrt((p0 * (1 - p0)) / n);
}

const third = (at: number, n: number) => Math.min(2, Math.floor((at * 3) / Math.max(1, n)));

/** The findings a learner would not see in the figures one at a time. Each needs INSIGHT_Z, and the sentences or differences to back it. */
function findInsights(
	readable: readonly Counted[],
	first: { reps: number; right: number },
	second: { reps: number; right: number },
): ListenInsight[] {
	const out: ListenInsight[] = [];
	const pct = (x: number) => `${Math.round(x * 100)}%`;

	// Where in the sentence the differences fall, against where the words are.
	const exposure = [0, 0, 0];
	const found = [0, 0, 0];
	for (const r of readable) {
		for (let i = 0; i < r.words; i++) exposure[third(i, r.words)]!++;
		for (const e of r.errors ?? []) if (e.target) found[third(e.at, r.words)]!++;
	}
	const diffs = found[0]! + found[1]! + found[2]!;
	const words = exposure[0]! + exposure[1]! + exposure[2]!;
	if (diffs >= ENDS_MIN_DIFFS && words > 0) {
		const z = (k: 0 | 2) => oneProportionZ(found[k]!, diffs, exposure[k]! / words);
		const endShare = found[2]! / diffs;
		const startShare = found[0]! / diffs;
		if (z(2) >= INSIGHT_Z && z(2) >= z(0))
			out.push({
				id: "ends",
				title: "You lose the ends of sentences",
				line: `${pct(endShare)} of the words you miss are in the last third of a sentence, which holds ${pct(exposure[2]! / words)} of the words.`,
			});
		else if (z(0) >= INSIGHT_Z)
			out.push({
				id: "start",
				title: "You lose the starts of sentences",
				line: `${pct(startShare)} of the words you miss are in the first third of a sentence, which holds ${pct(exposure[0]! / words)} of the words.`,
			});
	}

	// A new word taking the words around it with it.
	const withNew = readable.filter((r) => r.words >= 5 && r.stretchN > 0);
	const without = readable.filter((r) => r.words >= 5 && r.stretchN === 0);
	const other = (r: Counted) => (r.errors ?? []).some((e) => e.cause !== "new-word");
	const a = withNew.filter(other).length;
	const b = without.filter(other).length;
	if (withNew.length >= CUT_MIN_REPS && without.length >= CUT_MIN_REPS) {
		const z = twoProportionZ(a, withNew.length, b, without.length);
		if (z !== null && z >= INSIGHT_Z)
			out.push({
				id: "spillover",
				title: "A new word costs the words around it",
				line: `${pct(a / withNew.length)} of sentences with a new word had another word wrong, against ${pct(b / without.length)} of sentences with none.`,
			});
	}

	// The two halves of a session.
	if (first.reps >= CUT_MIN_REPS && second.reps >= CUT_MIN_REPS) {
		const z = twoProportionZ(first.right, first.reps, second.right, second.reps);
		if (z !== null && z <= -INSIGHT_Z)
			out.push({
				id: "warm-up",
				title: "Your ear needs a few sentences to warm up",
				line: `${pct(second.right / second.reps)} of the second half of a session is typed correctly, against ${pct(first.right / first.reps)} of the first.`,
			});
		else if (z !== null && z >= INSIGHT_Z)
			out.push({
				id: "tiring",
				title: "The second half of a session goes worse",
				line: `${pct(second.right / second.reps)} of the second half of a session is typed correctly, against ${pct(first.right / first.reps)} of the first.`,
			});
	}
	return out;
}

/** Words that went wrong in several sessions and in a large share of the sentences they were in. Words met only as a new word are not counted: that is vocabulary, not a habit. */
function findRepeats(readable: readonly Counted[]): RepeatedWord[] {
	const by = new Map<string, { appeared: number; missed: number; sessions: Set<number>; typed: Map<string, number> }>();
	for (const r of readable) {
		const seen = new Set(listenWords(r.sentence));
		for (const w of seen) {
			const t = by.get(w) ?? { appeared: 0, missed: 0, sessions: new Set<number>(), typed: new Map<string, number>() };
			t.appeared++;
			by.set(w, t);
		}
		const gone = new Set<string>();
		for (const e of r.errors ?? []) {
			if (!e.target || e.cause === "new-word" || gone.has(e.target)) continue;
			gone.add(e.target);
			const t = by.get(e.target);
			if (!t) continue;
			t.missed++;
			t.sessions.add(r.session);
			if (e.given) t.typed.set(e.given, (t.typed.get(e.given) ?? 0) + 1);
		}
	}
	return [...by.entries()]
		.filter(
			([, t]) =>
				t.appeared >= REPEAT_MIN_APPEARED &&
				t.missed >= REPEAT_MIN_MISSED &&
				t.sessions.size >= REPEAT_MIN_SESSIONS &&
				t.missed / t.appeared >= REPEAT_RATE,
		)
		.sort((x, y) => y[1].missed - x[1].missed || y[1].missed / y[1].appeared - x[1].missed / x[1].appeared)
		.slice(0, REPEATS_KEPT)
		.map(([word, t]) => ({
			word,
			appeared: t.appeared,
			missed: t.missed,
			sessions: t.sessions.size,
			typedAs: [...t.typed.entries()]
				.sort((p, q) => q[1] - p[1])
				.map(([g]) => g)
				.slice(0, 3),
		}));
}

// ─── The trends ─────────────────────────────────────────────────────────────

function weekOf(at: number): string {
	const d = new Date(at);
	const back = (d.getUTCDay() + 6) % 7;
	return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back)).toISOString().slice(0, 10);
}

const mean = (v: number[]): number | null =>
	v.length >= EFFORT_MIN_REPS ? v.reduce((a, b) => a + b, 0) / v.length : null;

/** Standard normal CDF (Abramowitz & Stegun 7.1.26, error under 1.5e-7). */
function normalCdf(z: number): number {
	const x = Math.abs(z) / Math.SQRT2;
	const t = 1 / (1 + 0.3275911 * x);
	const erf =
		1 -
		((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
	return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

/** Two-proportion z of hits a/n against b/m, or null when either window is too
 *  small for the normal approximation (fewer than MIN_EXPECTED expected hits or misses). */
export function twoProportionZ(a: number, n: number, b: number, m: number): number | null {
	if (n === 0 || m === 0) return null;
	// In counts, not shares: 40/50 leaves 1 - 0.8 a hair under 0.2 and would refuse 25 × 0.2 = 5.
	if (Math.min(n, m) * Math.min(a + b, n + m - a - b) < MIN_EXPECTED * (n + m)) return null;
	const pooled = (a + b) / (n + m);
	const se = Math.sqrt(pooled * (1 - pooled) * (1 / n + 1 / m));
	return se === 0 ? null : (a / n - b / m) / se;
}

/** Holm's step-down: which of these two-sided p-values are past chance with the
 *  family-wise error held at alpha. */
export function holm(ps: readonly number[], alpha = TREND_ALPHA): boolean[] {
	const order = ps.map((p, i) => [p, i] as const).sort((x, y) => x[0] - y[0]);
	const pass = ps.map(() => false);
	for (let k = 0; k < order.length; k++) {
		if (order[k]![0] > alpha / (order.length - k)) break;
		pass[order[k]![1]] = true;
	}
	return pass;
}

export function analyzeListening(lessons: readonly LoggedListen[], now: Date): ListenAnalysis {
	const cut = now.getTime() - TREND_DAYS * DAY_MS;
	type Rep = {
		at: number;
		day: string;
		session: number;
		half: 0 | 1 | null;
		words: number;
		stretchN: number;
		typed: boolean;
		right: boolean;
		replays: number;
		peeked: boolean;
		pace: number | null;
		errors: WordError[] | null;
		sentence: string;
		given: string;
		atIso: string;
	};
	const reps: Rep[] = [];
	let sessions = 0;
	for (const lesson of lessons) {
		if (lesson.mode !== "listen") continue;
		const at = Date.parse(lesson.at);
		if (!Number.isFinite(at)) continue;
		const session = sessions++;
		for (const [i, r] of lesson.reps.entries()) {
			const typed = r.kind === "dictation";
			// The words were heard: only the marks are off. Counted as right, as long as the text was not shown first.
			const right = r.verdict !== "wrong" && !r.peeked;
			// Causes need the stretch word as logged; an older typed miss without it, or a copied one, is not read.
			const errors =
				typed && !r.peeked && r.stretch !== undefined
					? r.verdict === "exact"
						? []
						: readTyped(r.sentence, r.given, r.stretch)
					: null;
			const syl = countSyllables(r.sentence);
			// A session of under six sentences has no first and second half worth comparing.
			const half = lesson.reps.length >= 6 ? (i < lesson.reps.length / 2 ? 0 : 1) : null;
			reps.push({
				at,
				day: lesson.at.slice(0, 10),
				session,
				half,
				words: listenWords(r.sentence).length,
				stretchN: r.stretch?.length ?? 0,
				typed,
				right,
				replays: r.replays ?? 0,
				peeked: !!r.peeked,
				pace: r.heardMs && r.heardMs >= 800 && syl >= 3 ? syl / (r.heardMs / 1000) : null,
				errors,
				sentence: r.sentence,
				given: r.given,
				atIso: lesson.at,
			});
		}
	}
	reps.sort((a, b) => a.at - b.at);
	const typedReps = reps.filter((r) => r.typed);
	const readable = typedReps.filter((r) => r.errors !== null);
	const missed = readable.filter((r) => r.errors!.length > 0);
	const sessionsOf = (rs: readonly Rep[]) => new Set(rs.map((r) => r.session)).size;
	const readSessions = sessionsOf(readable);
	const recentTyped = readable.filter((r) => r.at >= cut);
	const earlierTyped = readable.filter((r) => r.at < cut);
	const windowsOk = [recentTyped, earlierTyped].every(
		(w) => w.length >= CAUSE_TREND_MIN_SENTENCES && sessionsOf(w) >= CAUSE_TREND_MIN_SESSIONS,
	);

	// Causes: words, and sentences with the cause in each window.
	const tally = new Map<
		ListenCause,
		{ count: number; sentences: number; sessions: Set<number>; recent: number; earlier: number }
	>();
	for (const r of readable) {
		const seen = new Set<ListenCause>();
		for (const e of r.errors!) {
			const t = tally.get(e.cause) ?? { count: 0, sentences: 0, sessions: new Set<number>(), recent: 0, earlier: 0 };
			t.count++;
			if (!seen.has(e.cause)) {
				seen.add(e.cause);
				t.sentences++;
				t.sessions.add(r.session);
				if (r.at >= cut) t.recent++;
				else t.earlier++;
			}
			tally.set(e.cause, t);
		}
	}
	const listed = [...tally.entries()].filter(
		([, t]) => t.sentences >= CAUSE_MIN_SENTENCES && t.sessions.size >= CAUSE_MIN_SESSIONS,
	);
	const rare = [...tally.values()].reduce((n, t) => n + t.count, 0) - listed.reduce((n, [, t]) => n + t.count, 0);
	// Every listed cause is tested at once, so the bar is held across all of them.
	const zs = listed.map(([, t]) =>
		windowsOk ? twoProportionZ(t.recent, recentTyped.length, t.earlier, earlierTyped.length) : null,
	);
	const tested = zs.flatMap((z, i) => (z === null ? [] : [i]));
	const passed = holm(tested.map((i) => 2 * (1 - normalCdf(Math.abs(zs[i]!)))));
	const causes: CauseTrend[] = listed
		.map(([cause, t], i) => {
			const z = zs[i];
			const at = tested.indexOf(i);
			const trend: Trend = z === null || z === undefined ? "new" : passed[at] ? (z < 0 ? "better" : "worse") : "steady";
			return {
				cause,
				kind: LISTEN_CAUSES[cause].kind,
				count: t.count,
				recent: windowsOk ? Math.round((t.recent / recentTyped.length) * 100) : null,
				earlier: windowsOk ? Math.round((t.earlier / earlierTyped.length) * 100) : null,
				trend,
			};
		})
		.sort((a, b) => b.count - a.count);
	const total = causes.reduce((n, c) => n + c.count, 0);
	const kinds = (Object.keys(LISTEN_KIND_LABEL) as ListenKind[])
		.map((kind) => {
			const count = causes.filter((c) => c.kind === kind).reduce((n, c) => n + c.count, 0);
			return { kind, label: LISTEN_KIND_LABEL[kind], count, share: total ? count / total : 0 };
		})
		.filter((k) => k.count > 0)
		.sort((a, b) => b.count - a.count);

	// Weeks of accuracy over every sentence, typed or picked.
	const weekMap = new Map<string, { reps: number; right: number }>();
	for (const r of reps) {
		const w = weekMap.get(weekOf(r.at)) ?? { reps: 0, right: 0 };
		w.reps++;
		if (r.right) w.right++;
		weekMap.set(weekOf(r.at), w);
	}
	const weeks = [...weekMap.entries()]
		.sort(([a], [b]) => a.localeCompare(b))
		.slice(-WEEKS_KEPT)
		.map(([week, v]) => ({ week, ...v, few: v.reps < WEEK_MIN_REPS }));

	const recentAll = reps.filter((r) => r.at >= cut);
	const earlierAll = reps.filter((r) => r.at < cut);
	const slow = reps.filter((r) => r.pace !== null && r.pace < SLOW_PACE);
	const fast = reps.filter((r) => r.pace !== null && r.pace > FAST_PACE);
	const slowRight = slow.filter((r) => r.right).length;
	const fastRight = fast.filter((r) => r.right).length;
	const paceZ = twoProportionZ(slowRight, slow.length, fastRight, fast.length);
	const rightN = reps.filter((r) => r.right).length;
	const rate = (rs: readonly Rep[]) => ({ reps: rs.length, right: rs.filter((r) => r.right).length });
	const firstHalf = rate(reps.filter((r) => r.half === 0));
	const secondHalf = rate(reps.filter((r) => r.half === 1));
	const halfZ = twoProportionZ(firstHalf.right, firstHalf.reps, secondHalf.right, secondHalf.reps);
	const shortS = rate(reps.filter((r) => r.words > 0 && r.words <= SHORT_WORDS));
	const longS = rate(reps.filter((r) => r.words >= LONG_WORDS));
	const lengthZ = twoProportionZ(shortS.right, shortS.reps, longS.right, longS.reps);
	const insights = findInsights(
		readable,
		rate(reps.filter((r) => r.half === 0)),
		rate(reps.filter((r) => r.half === 1)),
	);
	const repeats = findRepeats(readable);
	const causeWeeks = [...new Set(readable.map((r) => weekOf(r.at)))]
		.sort()
		.slice(-WEEKS_KEPT)
		.map((week) => {
			const inWeek = readable.filter((r) => weekOf(r.at) === week);
			const causes: Partial<Record<ListenCause, number>> = {};
			for (const r of inWeek) for (const c of new Set(r.errors!.map((e) => e.cause))) causes[c] = (causes[c] ?? 0) + 1;
			return { week, read: inWeek.length, causes };
		});
	return {
		sentences: reps.length,
		typed: typedReps.length,
		sessions,
		from: reps[0]?.day ?? null,
		to: reps[reps.length - 1]?.day ?? null,
		right: reps.length ? rightN / reps.length : 0,
		range: reps.length ? wilson(rightN, reps.length) : null,
		readable: readable.length,
		read: missed.length,
		readSessions,
		weeks,
		causes,
		rare,
		kinds,
		replays: { recent: mean(recentAll.map((r) => r.replays)), earlier: mean(earlierAll.map((r) => r.replays)) },
		peeked: {
			recent: mean(recentAll.map((r) => (r.peeked ? 1 : 0))),
			earlier: mean(earlierAll.map((r) => (r.peeked ? 1 : 0))),
		},
		pace:
			slow.length >= PACE_MIN_REPS && fast.length >= PACE_MIN_REPS
				? {
						slow: { reps: slow.length, right: slowRight },
						fast: { reps: fast.length, right: fastRight },
						slowBelow: SLOW_PACE,
						fastAbove: FAST_PACE,
						fastHarder: paceZ !== null && paceZ >= TREND_Z,
					}
				: null,
		session:
			firstHalf.reps >= CUT_MIN_REPS && secondHalf.reps >= CUT_MIN_REPS
				? { first: firstHalf, second: secondHalf, tiring: halfZ !== null && halfZ >= TREND_Z }
				: null,
		length:
			shortS.reps >= CUT_MIN_REPS && longS.reps >= CUT_MIN_REPS
				? { short: shortS, long: longS, longHarder: lengthZ !== null && lengthZ >= TREND_Z }
				: null,
		causeWeeks,
		insights: [
			...insights,
			...(repeats.length
				? [
						{
							id: "repeat" as const,
							title: "Words that keep going wrong",
							line: repeats.map((w) => `${w.word} (${w.missed} of ${w.appeared} sentences)`).join(", ") + ".",
						},
					]
				: []),
		],
		repeats,
		misses: missed
			.slice(-MISSES_KEPT)
			.reverse()
			.map((r) => ({ at: r.atIso, sentence: r.sentence, given: r.given, errors: r.errors! })),
		ready:
			readable.length >= LISTEN_MIN_TYPED && missed.length >= LISTEN_MIN_MISSED && readSessions >= LISTEN_MIN_SESSIONS,
	};
}
