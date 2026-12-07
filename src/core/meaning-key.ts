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
