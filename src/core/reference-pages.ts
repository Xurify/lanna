import { LANGUAGES } from "./language.ts";

export const REFERENCE_PAGES: readonly string[] = [
	"/grammar/aspect",
	"/grammar/demonstratives",
	"/grammar/motion-verbs",
	"/grammar/future-tense",
	"/grammar/cases-overview",
	"/grammar/cases/nominative",
	"/grammar/cases/genitive",
	"/grammar/cases/dative",
	"/grammar/cases/accusative",
	"/grammar/cases/locative",
	"/grammar/cases/instrumental",
];

export const REFERENCE_ANCHORS: Readonly<Record<string, readonly string[]>> = {
	"/grammar/aspect": ["contrasts", "rule"],
	"/grammar/demonstratives": ["contrasts", "rule"],
};

export function referencePageUrl(
	slug: string,
	lang: keyof typeof LANGUAGES = "slovak",
	anchor?: string,
): string | null {
	if (!REFERENCE_PAGES.includes(slug)) return null;
	if (anchor !== undefined && !(REFERENCE_ANCHORS[slug] ?? []).includes(anchor)) return null;
	const base = LANGUAGES[lang]?.referenceSite?.baseUrl;
	if (!base) return null;
	return anchor === undefined ? `${base}${slug}` : `${base}${slug}#${anchor}`;
}

export function isAllowedReferenceUrl(url: string, lang: keyof typeof LANGUAGES = "slovak"): boolean {
	const hash = url.indexOf("#");
	const page = hash === -1 ? url : url.slice(0, hash);
	const anchor = hash === -1 ? undefined : url.slice(hash + 1);
	return REFERENCE_PAGES.some(
		(slug) =>
			referencePageUrl(slug, lang) === page && (anchor === undefined || referencePageUrl(slug, lang, anchor) === url),
	);
}
