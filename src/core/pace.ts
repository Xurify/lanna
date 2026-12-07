const SK_VOWELS = "aeiouyáäéíóôúý";
const RU_VOWELS = "аеёиоуыэюя";

export function countSyllables(text: string, lang = "sk"): number {
	const words = text.toLowerCase().match(/[\p{L}]+/gu) ?? [];
	let n = 0;
	for (const w of words) {
		if (lang === "ru") {
			for (const c of w) if (RU_VOWELS.includes(c)) n++;
			continue;
		}
		for (let i = 0; i < w.length; i++) {
			const c = w[i]!;
			if (SK_VOWELS.includes(c)) {
				if (c === "i" && i + 1 < w.length && "aeu".includes(w[i + 1]!)) i++;
				n++;
			} else if (
				"rlŕĺ".includes(c) &&
				w.length > 1 &&
				(i === 0 || !SK_VOWELS.includes(w[i - 1]!)) &&
				(i + 1 === w.length || !SK_VOWELS.includes(w[i + 1]!))
			) {
				n++;
			}
		}
	}
	return n;
}
