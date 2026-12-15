import { normalizeAnswer } from "./language.ts";

const SLOVAK_VARIANTS: readonly (readonly string[])[] = [
	["zas", "zase", "zasa"],
	["späť", "naspäť"],
	["zatiaľ čo", "zatiaľčo"],
	["tiež", "taktiež"],
	["dovidenia", "do videnia"],
	["pretože", "lebo"],
	["opäť", "znova", "znovu"],
	["odvtedy", "od vtedy"],
];

const SLOVAK_STAND_INS: Readonly<Record<string, readonly string[]>> = {
	opätovne: ["opäť", "znova", "znovu"],
	"stále ešte": ["stále"],
};

const VARIANTS_BY_TAG: Record<string, readonly (readonly string[])[]> = {
	"sk-SK": SLOVAK_VARIANTS,
	sk: SLOVAK_VARIANTS,
};

const ESTONIAN_STAND_INS: Readonly<Record<string, readonly string[]>> = {
	kuid: ["aga", "ent"],
	ent: ["aga", "kuid"],
};

const STAND_INS_BY_TAG: Record<string, Readonly<Record<string, readonly string[]>>> = {
	"sk-SK": SLOVAK_STAND_INS,
	sk: SLOVAK_STAND_INS,
	"et-EE": ESTONIAN_STAND_INS,
	et: ESTONIAN_STAND_INS,
};

export function knownVariants(word: string, tag = "sk-SK"): string[] {
	const n = normalizeAnswer(word, tag);
	if (!n) return [];
	const sets = VARIANTS_BY_TAG[tag] ?? VARIANTS_BY_TAG[tag.slice(0, 2)] ?? [];
	const standIns = STAND_INS_BY_TAG[tag] ?? STAND_INS_BY_TAG[tag.slice(0, 2)] ?? {};
	const results: string[] = [...(standIns[n] ?? [])];
	for (const set of sets) {
		const matches = set.some((member) => normalizeAnswer(member, tag) === n);
		if (matches) {
			for (const member of set) {
				const memberNorm = normalizeAnswer(member, tag);
				if (memberNorm !== n && !results.includes(member)) {
					results.push(member);
				}
			}
		}
	}
	return results;
}

export function isVariantMatch(
	expected: string,
	given: string,
	tag = "sk-SK",
	alternatives: readonly string[] = [],
): boolean {
	const e = normalizeAnswer(expected, tag);
	const g = normalizeAnswer(given, tag);
	if (!g || !e || e === g) return false;
	const allAlts = [...alternatives, ...knownVariants(expected, tag)];
	for (const alt of allAlts) {
		const a = normalizeAnswer(alt, tag);
		if (a === g) return true;
	}
	return false;
}
