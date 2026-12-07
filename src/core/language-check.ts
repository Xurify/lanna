import { checkEstonian } from "./estonian-check.ts";
import { checkRussian } from "./russian-check.ts";
import {
	checkSlovak,
	checkerNote,
	OWN_REPLY_NOTE,
	OWN_REPLY_THEN,
	ownReplyNote,
	type SlovakLookup,
} from "./slovak-check.ts";

interface CheckIssue {
	rule: string;
	found: string;
	fix?: string;
	why: string;
}

interface TextCheck {
	verified: boolean;
	issues: CheckIssue[];
}

const CHECKED_LANGUAGES = ["slovak", "russian", "estonian"] as const;
type CheckedLanguage = (typeof CHECKED_LANGUAGES)[number];

export function hasChecker(language: string): language is CheckedLanguage {
	return (CHECKED_LANGUAGES as readonly string[]).includes(language);
}

export function checkText(language: string, text: string, lookup?: SlovakLookup): TextCheck | null {
	if (language === "slovak") return checkSlovak(text, lookup);
	if (language === "russian") return checkRussian(text);
	if (language === "estonian") return checkEstonian(text);
	return null;
}

export const checkNote: (check: TextCheck) => string | null = checkerNote;

export function issueLine(issue: CheckIssue): string {
	return `${issue.found}${issue.fix ? ` → ${issue.fix}` : ""}: ${issue.why}`;
}

const CONTRAST_MARK: Record<Exclude<CheckedLanguage, "slovak">, RegExp> = {
	russian: /(?<!\p{L})(not|never|wrong|instead|wrote|не|неправильно|ошибка|вместо|нельзя)(?!\p{L})|[✗→]|~~/iu,
	estonian: /(?<!\p{L})(not|never|wrong|instead|wrote|mitte|vale|valesti|asemel|vaid)(?!\p{L})|[✗→]|~~/iu,
};
const LOCALE: Record<CheckedLanguage, string> = { slovak: "sk", russian: "ru", estonian: "et" };

export function ownReplyNoteFor(
	language: string,
	reply: string,
	learnerText: string,
	lookup?: SlovakLookup,
	then = OWN_REPLY_THEN,
): string | null {
	if (language === "slovak") return ownReplyNote(reply, learnerText, lookup, then);
	if (language !== "russian" && language !== "estonian") return null;
	const locale = LOCALE[language];
	const fold = (s: string) =>
		s
			.normalize("NFD")
			.replace(/\u0301/gu, "")
			.normalize("NFC")
			.toLocaleLowerCase(locale)
			.replace(/\s+/gu, " ");
	const said = fold(learnerText);
	const sentences = reply.split(/(?<=[.!?])\s+|\n+/u).map(fold);
	const contrasted = (found: string, fix: string) =>
		sentences.some(
			(s) => s.includes(found) && s.replaceAll(found, "").includes(fix) && CONTRAST_MARK[language].test(s),
		);
	const slips = (checkText(language, reply)?.issues ?? []).filter(
		(i) => i.fix && !said.includes(fold(i.found)) && !contrasted(fold(i.found), fold(i.fix)),
	);
	if (slips.length === 0) return null;
	const lines = slips.map(issueLine);
	return `${OWN_REPLY_NOTE}, certain rules only: ${lines.join(" ")} ${then}]`;
}
