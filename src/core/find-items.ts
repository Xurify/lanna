const MARKS = /\p{M}/gu;
const WHOLE = 4;
const START = 3;
const WORD_START = 2;
const INSIDE = 1;

function plain(text: string): string {
	return text.normalize("NFD").replace(MARKS, "").toLowerCase();
}

function fit(word: string, text: string): number {
	const at = text.indexOf(word);
	if (at < 0) return 0;
	if (at === 0) return text === word ? WHOLE : START;
	return /[\p{L}\p{N}]/u.test(text[at - 1]!) ? INSIDE : WORD_START;
}

export function findItems<Item>(
	items: readonly Item[],
	query: string,
	textsOf: (item: Item) => readonly string[],
): Item[] {
	const words = plain(query).split(/\s+/).filter(Boolean);
	return items
		.flatMap((item) => {
			const texts = textsOf(item).map(plain);
			const fits = words.map((word) => Math.max(...texts.map((text) => fit(word, text))));
			return fits.includes(0) ? [] : [{ item, score: fits.reduce((sum, best) => sum + best, 0) }];
		})
		.toSorted((left, right) => right.score - left.score)
		.map(({ item }) => item);
}
