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
