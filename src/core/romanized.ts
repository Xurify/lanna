const LETTERS: Readonly<Record<string, string>> = {
	а: "a",
	б: "b",
	в: "[vw]",
	г: "g",
	д: "d",
	е: "(?:e|ye|je|ie|yo|jo|io|ë)",
	ж: "(?:zh|ž)",
	з: "z",
	и: "i",
	й: "[yj]",
	к: "k",
	л: "l",
	м: "m",
	н: "n",
	о: "o",
	п: "p",
	р: "r",
	с: "s",
	т: "t",
	у: "u",
	ф: "f",
	х: "(?:kh|h|x)",
	ц: "(?:ts|tz|c)",
	ч: "(?:ch|č)",
	ш: "(?:sh|š)",
	щ: "(?:shch|sch|šč|ŝ)",
	ъ: "[\"']*",
	ы: "y",
	ь: "'?",
	э: "[eè]",
	ю: "(?:yu|ju|iu|û)",
	я: "(?:ya|ja|ia|â)",
};

const HUSHING_YO = "(?:e|ye|je|ie|yo|jo|io|o|ë)";
const NOT_INFINITIVES = new Set("мать пять девять десять опять кровать память печать путь суть сеть".split(" "));
const isRussian = (tag: string) => /^ru\b/.test(tag);

export function isRomanized(given: string, tag: string): boolean {
	return isRussian(tag) && /\p{Script=Latin}/u.test(given) && !/\p{Script=Cyrillic}/u.test(given);
}

function plainLatin(text: string): string {
	return text
		.normalize("NFD")
		.replace(/\u0301/g, "")
		.normalize("NFC")
		.toLowerCase()
		.replace(/[’‘ʹʼ′`´]/g, "'")
		.replace(/[“”ʺ″]/g, '"')
		.replace(/[^\p{L}\p{N}'"]+/gu, " ")
		.replace(/(^| )['"]+/g, "$1")
		.trim();
}

function plainCyrillic(text: string): string {
	return text
		.normalize("NFD")
		.replace(/[\u0300\u0301]/g, "")
		.normalize("NFC")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

function wordPattern(word: string): string {
	const marksInfinitive = /[аеиоуыюяё]ть(?:ся)?$/.test(word) && !NOT_INFINITIVES.has(word);
	const adjectiveEnd = /[иы]й$/.test(word);
	const letters = [...word];
	let pattern = "";
	for (let i = 0; i < letters.length; i++) {
		const letter = letters[i]!;
		const before = letters[i - 1] ?? "";
		if (adjectiveEnd && i === letters.length - 2) {
			pattern += letter === "и" ? (/[гкх]/.test(before) ? "(?:i[yji]|y)" : "(?:i[yj]|y)") : "(?:y[yji]|y)";
			break;
		}
		if (letter === "ё" || (letter === "е" && /[жчшщ]/.test(before))) pattern += HUSHING_YO;
		else if (letter === "ь" && before === "т" && marksInfinitive) pattern += "'";
		else if (letter === "й" && i < letters.length - 1) pattern += "[yji]";
		else if (letter === "я" && before === "и") pattern += "(?:ya|ja|ia|â|a)";
		else pattern += LETTERS[letter] ?? letter;
	}
	return pattern;
}

export function matchesRomanized(expected: string, given: string): boolean {
	const words = plainCyrillic(expected).split(" ");
	if (!words[0]) return false;
	return new RegExp(`^${words.map(wordPattern).join(" ")}$`, "u").test(plainLatin(given));
}

const TO_CYRILLIC: ReadonlyArray<readonly [string, string]> = [
	["shch", "щ"],
	["sch", "щ"],
	["šč", "щ"],
	["zh", "ж"],
	["kh", "х"],
	["ts", "ц"],
	["tz", "ц"],
	["ch", "ч"],
	["sh", "ш"],
	["yu", "ю"],
	["ju", "ю"],
	["iu", "ю"],
	["ya", "я"],
	["ja", "я"],
	["ia", "ия"],
	["yo", "ё"],
	["jo", "ё"],
	["ye", "е"],
	["je", "е"],
	["ž", "ж"],
	["č", "ч"],
	["š", "ш"],
	["ŝ", "щ"],
	["ë", "ё"],
	["è", "э"],
	["û", "ю"],
	["â", "я"],
	["a", "а"],
	["b", "б"],
	["c", "ц"],
	["d", "д"],
	["e", "е"],
	["f", "ф"],
	["g", "г"],
	["h", "х"],
	["i", "и"],
	["j", "й"],
	["k", "к"],
	["l", "л"],
	["m", "м"],
	["n", "н"],
	["o", "о"],
	["p", "п"],
	["r", "р"],
	["s", "с"],
	["t", "т"],
	["u", "у"],
	["v", "в"],
	["w", "в"],
	["x", "х"],
	["z", "з"],
	["'", "ь"],
	['"', "ъ"],
];

function spellWord(word: string): string {
	let out = "";
	for (let at = 0; at < word.length;) {
		const rest = word.slice(at);
		const startsWord = at === 0;
		if (startsWord && /^e/.test(rest)) {
			out += /^e(?:t[aoiu]|kr|kz|ks)/.test(rest) ? "э" : "е";
			at += 1;
			continue;
		}
		if (rest === "ye" && /[бвгджзклмнпрстфхцчшщ]$/.test(out)) return `${out}ые`;
		if (rest === "y" && /[гкх]$/.test(out)) return `${out}ий`;
		const pair = TO_CYRILLIC.find(([latin]) => rest.startsWith(latin));
		if (pair) {
			out += pair[1];
			at += pair[0].length;
			continue;
		}
		out += rest[0] === "y" ? (/[аеёиоуыэюя]$/.test(out) ? "й" : "ы") : rest[0]!;
		at += 1;
	}
	return out;
}

export function inCyrillic(given: string, tag: string, known: readonly string[] = []): string {
	if (!isRomanized(given, tag)) return given;
	const whole = known.find((form) => matchesRomanized(form, given));
	if (whole) return whole;
	const knownWords = known.flatMap((text) => text.split(/[^\p{L}\p{M}]+/u)).filter(Boolean);
	return plainLatin(given)
		.split(" ")
		.map((word) => knownWords.find((form) => matchesRomanized(form, word)) ?? spellWord(word))
		.join(" ");
}
