import { activeProfile } from "../../config.ts";
import { slovakLookup } from "../agent/lexicon.ts";
import { checkText, hasChecker, issueLine } from "../core/language-check.ts";
import { vetPracticeDrill, type PracticeWidget, type VettedDrill } from "../core/practice-widgets.ts";

export function vetDrillForActiveLanguage(kind: PracticeWidget, source: string): VettedDrill | null {
	const profile = activeProfile();
	if (!hasChecker(profile)) return vetPracticeDrill(kind, source);
	const lookup = profile === "slovak" ? (slovakLookup(profile) ?? undefined) : undefined;
	return vetPracticeDrill(kind, source, (sentence) => {
		const issue = checkText(profile, sentence, lookup)?.issues[0];
		return issue ? issueLine(issue) : null;
	});
}
