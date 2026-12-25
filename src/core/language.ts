export type LanguageId = string;

import { isOtherMarkForm } from "./mark-forms.ts";
import { isRomanized, matchesRomanized } from "./romanized.ts";
import { isVariantMatch, knownVariants } from "./variants.ts";
export { isVariantMatch, knownVariants };

export interface LanguageReferenceSite {
	label: string;
	// The bare slovak.wiki domain redirects to https://www.slovak.wiki.
	baseUrl: string;
	wordUrl?: string;
}

export function referenceLink(
	site: LanguageReferenceSite,
	word: { slug?: string; lemma?: string; query?: string },
): string {
	const query = (word.query ?? "").trim();
	if (site.wordUrl) {
		const lemma = (word.lemma ?? query).trim();
		return lemma ? site.wordUrl.replace("{word}", encodeURIComponent(lemma)) : site.baseUrl;
	}
	if (word.slug && !word.slug.includes(" ") && word.slug !== "word")
		return `${site.baseUrl}/dictionary/${encodeURIComponent(word.slug)}`;
	return query ? `${site.baseUrl}/search?q=${encodeURIComponent(query)}` : `${site.baseUrl}/dictionary`;
}

export interface LanguageInfo {
	id: LanguageId | string;
	tag: string;
	code: string;
	endonym: string;
	english: string;
	specialLetters: string[];
	edgeVoices: string[];
	referenceSite?: LanguageReferenceSite;
	captionFallbacks?: Array<{ code: string; english: string }>;
	country?: string;
	promptExamples?: PromptExamples;
	fsiCategory?: 1 | 2 | 3 | 4;
}

export interface PromptExamples {
	clauseWords?: string;
	captionNoise?: string;
	repairHints?: string;
	tryAgain?: string;
	diacriticPair?: string;
	caseNote?: string;
	frame?: string;
	pastSentence?: string;
	spellingSlips?: string;
}

export function countryOf(info: Pick<LanguageInfo, "tag" | "country">): string {
	if (info.country) return info.country;
	const region = info.tag.split("-")[1];
	try {
		return (region && new Intl.DisplayNames(["en"], { type: "region" }).of(region)) || "the country";
	} catch {
		return "the country";
	}
}
export const LANGUAGES: Record<LanguageId, LanguageInfo> & { readonly slovak: LanguageInfo } = {
	slovak: {
		id: "slovak",
		tag: "sk-SK",
		code: "sk",
		endonym: "Slovenčina",
		english: "Slovak",
		specialLetters: ["á", "ä", "č", "ď", "é", "í", "ĺ", "ľ", "ň", "ó", "ô", "ŕ", "š", "ť", "ú", "ý", "ž"],
		edgeVoices: ["sk-SK-ViktoriaNeural", "sk-SK-LukasNeural"],
		referenceSite: {
			label: "slovak.wiki",
			baseUrl: "https://www.slovak.wiki",
		},
		captionFallbacks: [{ code: "cs", english: "Czech" }],
		fsiCategory: 3,
		promptExamples: {
			clauseWords: `"že", "keď", "lebo"`,
			captionNoise: `"tak, tak", "ktoré to nie sú veci, ktoré to nie sú"`,
			repairHints: "(do škol…? skús ešte raz) or (včera — bol, bola…?)",
			tryAgain: "skús ešte raz",
			diacriticPair: "vina ≠ vína",
			caseNote: `"After prijal the object is accusative, and feminine -a nouns take -u there"`,
			frame: "Idem do ___ (škola).",
			pastSentence: "Píšem list.",
			spellingSlips: "A consonant written as it is said (had as hat) and i against y are spelling rules",
		},
	},
};

export function captionLanguageName(code: string): string {
	for (const info of [...Object.values(LANGUAGES), ...registry().values()]) {
		if (info.code === code) return info.english;
		const fallback = info.captionFallbacks?.find((f) => f.code === code);
		if (fallback) return fallback.english;
	}
	return LANGUAGE_CATALOG.find((l) => l.tag.split("-")[0] === code)?.english ?? code;
}

// Tatoeba uses ISO 639-3 codes, kaikki.org names a Wiktionary language in English,
// and FrequencyWords (OpenSubtitles 2018) has its own short codes.
export interface CatalogLanguage extends LanguageInfo {
	tatoeba: string;
	wiktionary: string;
	frequency?: string;
}

type CatalogRow = [
	id: string,
	tag: string,
	endonym: string,
	english: string,
	voices: [string, string],
	tatoeba: string,
	wiktionary: string,
	frequency?: string,
];

const FSI: Record<string, 1 | 3> = {
	bulgarian: 3,
	czech: 3,
	estonian: 3,
	norwegian: 1,
	polish: 3,
	romanian: 1,
	russian: 3,
};

const CATALOG_ROWS: CatalogRow[] = [
	[
		"bulgarian",
		"bg-BG",
		"Български",
		"Bulgarian",
		["bg-BG-KalinaNeural", "bg-BG-BorislavNeural"],
		"bul",
		"Bulgarian",
		"bg",
	],
	["czech", "cs-CZ", "Čeština", "Czech", ["cs-CZ-VlastaNeural", "cs-CZ-AntoninNeural"], "ces", "Czech", "cs"],
	["estonian", "et-EE", "Eesti", "Estonian", ["et-EE-AnuNeural", "et-EE-KertNeural"], "est", "Estonian", "et"],
	[
		"norwegian",
		"nb-NO",
		"Norsk bokmål",
		"Norwegian",
		["nb-NO-PernilleNeural", "nb-NO-FinnNeural"],
		"nob",
		"Norwegian Bokmål",
		"no",
	],
	["polish", "pl-PL", "Polski", "Polish", ["pl-PL-ZofiaNeural", "pl-PL-MarekNeural"], "pol", "Polish", "pl"],
	["romanian", "ro-RO", "Română", "Romanian", ["ro-RO-AlinaNeural", "ro-RO-EmilNeural"], "ron", "Romanian", "ro"],
	["russian", "ru-RU", "Русский", "Russian", ["ru-RU-SvetlanaNeural", "ru-RU-DmitryNeural"], "rus", "Russian", "ru"],
];

export const LANGUAGE_CATALOG: CatalogLanguage[] = CATALOG_ROWS.map(
	([id, tag, endonym, english, voices, tatoeba, wiktionary, frequency]) => ({
		id,
		tag,
		code: tag.split("-")[0]!,
		endonym,
		english,
		specialLetters: [],
		edgeVoices: [...voices],
		referenceSite: {
			label: "Wiktionary",
			baseUrl: "https://en.wiktionary.org",
			wordUrl: `https://en.wiktionary.org/wiki/{word}#${wiktionary.replace(/ /g, "_")}`,
		},
		tatoeba,
		wiktionary,
		...(frequency ? { frequency } : {}),
		...(FSI[id] ? { fsiCategory: FSI[id] } : {}),
	}),
);

export function catalogLanguage(id: string): CatalogLanguage | undefined {
	return LANGUAGE_CATALOG.find((l) => l.id === id);
}

// Added languages live on globalThis: `next dev` evaluates this module once
// per route, and a language registered by one route must be known to all.
const REGISTRY_KEY = "__lannaLanguages";
function registry(): Map<string, LanguageInfo> {
	const g = globalThis as unknown as Record<string, Map<string, LanguageInfo> | undefined>;
	return (g[REGISTRY_KEY] ??= new Map());
}

export function registerLanguage(info: LanguageInfo): void {
	if (info.id in LANGUAGES) return;
	registry().set(info.id, info);
}

export function languageById(id: string): LanguageInfo | undefined {
	return (LANGUAGES as Record<string, LanguageInfo>)[id] ?? registry().get(id);
}

export function parseLanguageInfo(raw: unknown): LanguageInfo | null {
	if (!raw || typeof raw !== "object") return null;
	const r = raw as Record<string, unknown>;
	const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
	const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
	const id = str(r.id);
	const tag = str(r.tag);
	const code = str(r.code);
	if (!id || !LANGUAGE_ID_RE.test(id) || !tag || !code) return null;
	const site = r.referenceSite as Record<string, unknown> | undefined;
	const label = str(site?.label);
	const baseUrl = str(site?.baseUrl);
	const wordUrl = str(site?.wordUrl);
	const fsi = r.fsiCategory;
	return {
		id,
		tag,
		code,
		endonym: str(r.endonym) ?? id,
		english: str(r.english) ?? id,
		specialLetters: strs(r.specialLetters),
		edgeVoices: strs(r.edgeVoices),
		...(label && baseUrl ? { referenceSite: { label, baseUrl, ...(wordUrl ? { wordUrl } : {}) } } : {}),
		...(fsi === 1 || fsi === 2 || fsi === 3 || fsi === 4 ? { fsiCategory: fsi } : {}),
	};
}

export const LANGUAGE_ID_RE = /^[a-z][a-z-]{1,31}$/;

export const LANGUAGE_IDS = Object.keys(LANGUAGES) as LanguageId[];

export function isLanguageId(v: unknown): v is LanguageId {
	return typeof v === "string" && v in LANGUAGES;
}

export function languageByCode(code: string): LanguageInfo | undefined {
	return [...Object.values(LANGUAGES), ...registry().values()].find((l) => l.code === code);
}

export const TUTOR_VOICE: LanguageInfo = {
	id: "english",
	tag: "en-US",
	code: "en",
	endonym: "English",
	english: "English",
	specialLetters: [],
	edgeVoices: ["en-US-AvaNeural", "en-US-AndrewNeural"],
};

export function voiceLanguage(code: string): LanguageInfo | undefined {
	return (
		languageByCode(code) ??
		LANGUAGE_CATALOG.find((language) => language.code === code) ??
		(code === TUTOR_VOICE.code ? TUTOR_VOICE : undefined)
	);
}

// Unicode NFD splits a letter with a mark into its base letter and the combining mark.
export function foldDiacritics(text: string): string {
	return text
		.normalize("NFD")
		.replace(/\p{M}+/gu, "")
		.normalize("NFC");
}

const LATIN_LOOKALIKES: Readonly<Record<string, string>> = {
	a: "а",
	c: "с",
	e: "е",
	o: "о",
	p: "р",
	x: "х",
	y: "у",
	k: "к",
};

const isRussian = (tag: string) => tag === "ru" || tag.startsWith("ru-");
const writesApostropheForCaron = (tag: string) => /^(sk|cs)\b/.test(tag);

export function normalizeAnswer(text: string, tag = "sk-SK"): string {
	const s = text
		.normalize("NFC")
		.replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, "")
		.replace(/[\u0300\u0301]/g, "")
		.toLocaleLowerCase(tag)
		.replace(/\s+/g, " ")
		.trim()
		.replace(/^[\s"'‘’‚„“”«»‹›(¿¡]+|[\s"'‘’‚„“”«»‹›.,!?;:)…]+$/gu, "")
		.replace(/[.,!?;:…]+(?= )/gu, "")
		.replace(/\S*\p{Script=Cyrillic}\S*/gu, (word) => word.replace(/[aceopxyk]/g, (ch) => LATIN_LOOKALIKES[ch]!));
	return isRussian(tag) ? s.replace(/ё/g, "е") : s;
}

function answerFold(normalized: string, tag: string): string {
	if (isRussian(tag)) return normalized;
	const plain = writesApostropheForCaron(tag) ? normalized.replace(/([dtln])['’]/g, "$1") : normalized;
	return foldDiacritics(plain);
}

export type AnswerVerdict = "exact" | "accents" | "wrong";

export function compareAnswer(
	expected: string,
	given: string,
	tag = "sk-SK",
	alternatives: readonly string[] = [],
): AnswerVerdict {
	const g = normalizeAnswer(given, tag);
	if (!g) return "wrong";
	if (isRomanized(given, tag))
		return [expected, ...alternatives, ...knownVariants(expected, tag)].some(
			(answer) => normalizeAnswer(answer, tag) === g || matchesRomanized(answer, given),
		)
			? "exact"
			: "wrong";
	const accepted = [expected, ...alternatives, ...knownVariants(expected, tag)]
		.map((a) => normalizeAnswer(a, tag))
		.filter(Boolean);
	if (accepted.includes(g)) return "exact";
	const folded = answerFold(g, tag);
	const slip = accepted.some((a) => answerFold(a, tag) === folded && !isOtherMarkForm(a, g, tag));
	return slip ? "accents" : "wrong";
}

export function diacriticSlips(expected: string, given: string, tag = "sk-SK"): number[] {
	const e = [...expected.normalize("NFC")];
	const g = [...given.normalize("NFC").trim()];
	if (e.length !== g.length) return [];
	const out: number[] = [];
	for (let i = 0; i < e.length; i++) {
		const a = e[i]!.toLocaleLowerCase(tag);
		const b = g[i]!.toLocaleLowerCase(tag);
		if (a !== b && foldDiacritics(a) === foldDiacritics(b)) out.push(i);
	}
	return out;
}
