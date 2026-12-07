/**
 * Two English meanings a reader would take as the same answer share a key:
 * case, punctuation, articles and contractions do not change what a
 * sentence says ("It's cold." and "It is cold" are one answer). A choice
 * that offers both has two right options, or two that give each other away.
 */

const CONTRACTIONS: Array<[RegExp, string]> = [
	[/\bcan't\b/g, "cannot"],
	[/\bwon't\b/g, "will not"],
	[/\bn't\b/g, " not"],
	[/'m\b/g, " am"],
	[/'re\b/g, " are"],
	[/'ve\b/g, " have"],
	[/'ll\b/g, " will"],
	[/'d\b/g, " would"],
	[/\b(he|she|it|that|what|there|who)'s\b/g, "$1 is"],
];

const ARTICLES = new Set(["a", "an", "the"]);

export function meaningKey(text: string): string {
	let s = text.normalize("NFC").toLowerCase().replace(/[’‘]/g, "'");
	for (const [re, to] of CONTRACTIONS) s = s.replace(re, to);
	return s
		.replace(/[^\p{L}\p{N}' ]+/gu, " ")
		.split(/\s+/)
		.filter((w) => w && !ARTICLES.has(w))
		.join(" ");
}
