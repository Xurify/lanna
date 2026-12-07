/**
 * Forms of one Slovak word that are spelled alike without their marks:
 * mesta (genitive singular) and mestá (nominative plural), deti and detí.
 * Typing one for the other is a wrong case, number or person, not a spelling
 * slip, so it earns no partial credit. Two different words that only marks
 * tell apart (vina and vína, chyba and chýba) are not listed: that is a
 * spelling slip on a word the learner knows. Pure and browser-safe.
 */

import { SLOVAK_MARK_FORMS } from "./mark-forms-data.ts";

const fold = (s: string) =>
	s
		.normalize("NFD")
		.replace(/\p{M}+/gu, "")
		.normalize("NFC");

let groupsByFold: Map<string, Array<ReadonlySet<string>>> | null = null;

function slovakGroups(): Map<string, Array<ReadonlySet<string>>> {
	if (groupsByFold) return groupsByFold;
	const byFold = new Map<string, Array<ReadonlySet<string>>>();
	for (const group of SLOVAK_MARK_FORMS.join("|").split("|")) {
		const forms = group.split(" ");
		const key = fold(forms[0]!);
		byFold.set(key, [...(byFold.get(key) ?? []), new Set(forms)]);
	}
	groupsByFold = byFold;
	return byFold;
}

/** Whether `given` differs from `expected` by marks that spell another form
 *  of the same word, compared word by word. Both are normalized answers. */
export function isOtherMarkForm(expected: string, given: string, tag: string): boolean {
	if (!/^sk\b/.test(tag)) return false;
	const e = expected.split(" ");
	const g = given.split(" ");
	if (e.length !== g.length) return false;
	const groups = slovakGroups();
	return e.some((word, i) => {
		const typed = g[i]!;
		return word !== typed && (groups.get(fold(word)) ?? []).some((forms) => forms.has(word) && forms.has(typed));
	});
}
