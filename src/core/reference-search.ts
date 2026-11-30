/**
 * Find the passages of the Slovak reference that speak to one question, across
 * every chapter, so the tutor reads the rule itself instead of a chapter that
 * may not cover it.
 */

export type ReferencePassage = { chapter: string; heading: string; text: string; score: number };

const IGNORED = new Set(
	"the and for with when what why how does that this than not are was use used using slovak word words form forms rule rules say mean means between which take takes into from like about after before there their they them have has can to of in is it on at an or be as by if we he me my different difference change changes changed always never same both another thing things person people really actually explain instead question sentence example way ways one two".split(
		" ",
	),
);
const STEM = 5;

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Case endings are mostly vowels: pošta, poštu, pošty and pošte share "post". */
function stem(word: string): string {
	const bare = word.replace(/[aeiouy]+$/u, "");
	const kept = bare.length >= 3 ? bare : word;
	return kept.slice(0, Math.max(STEM, kept.length - 3));
}

function stems(text: string): Set<string> {
	const out = new Set<string>();
	for (const word of fold(text).match(/(?<!\p{L})-?\p{L}+/gu) ?? []) {
		if (word.length < 2 || IGNORED.has(word)) continue;
		out.add(word.startsWith("-") ? word : stem(word));
	}
	return out;
}

type Block = { chapter: string; heading: string; text: string; stems: Set<string>; headingStems: Set<string> };

export function referenceBlocks(chapters: Record<string, string>): Block[] {
	const blocks: Block[] = [];
	for (const [chapter, body] of Object.entries(chapters)) {
		let heading = "";
		let tableHead = "";
		for (const part of body.split(/\r?\n\s*\r?\n/u)) {
			const lines = part.split(/\r?\n/u);
			for (const line of lines) if (/^#{1,6}\s/u.test(line)) heading = line.replace(/^#+\s*/u, "").trim();
			const prose = lines.filter((line) => !/^#{1,6}\s/u.test(line));
			const isTable = prose.length > 0 && prose.every((line) => line.trimStart().startsWith("|"));
			if (isTable) {
				tableHead = prose[0] ?? "";
				for (const row of prose.slice(2))
					blocks.push({
						chapter,
						heading,
						text: `${tableHead}\n${row}`,
						stems: stems(`${heading} ${tableHead} ${row}`),
						headingStems: stems(heading),
					});
				continue;
			}
			const text = prose.join("\n").trim();
			if (text)
				blocks.push({ chapter, heading, text, stems: stems(`${heading} ${text}`), headingStems: stems(heading) });
		}
	}
	return blocks;
}

/** The best passages for the query, or none when no passage shares enough of it. */
export function searchReference(blocks: Block[], query: string, limit = 6, maxChars = 3500): ReferencePassage[] {
	const wanted = [...stems(query)];
	if (wanted.length === 0) return [];
	const df = new Map(wanted.map((s) => [s, blocks.filter((b) => b.stems.has(s)).length]));
	const weight = (s: string) => Math.log((blocks.length + 1) / ((df.get(s) ?? 0) + 1));
	const needed = wanted.length >= 3 ? 2 : 1;
	const scored = blocks
		.map((block) => {
			const hits = wanted.filter((s) => block.stems.has(s));
			return {
				block,
				hits: hits.length,
				score: hits.reduce((n, s) => n + weight(s) * (block.headingStems.has(s) ? 2 : 1), 0),
			};
		})
		.filter((r) => r.hits >= needed)
		.sort((a, b) => b.score - a.score);
	const out: ReferencePassage[] = [];
	let chars = 0;
	for (const { block, score } of scored) {
		if (out.length >= limit) break;
		if (chars + block.text.length > maxChars) continue;
		out.push({ chapter: block.chapter, heading: block.heading, text: block.text, score });
		chars += block.text.length;
	}
	return out;
}
