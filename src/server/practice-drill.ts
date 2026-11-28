import { activeProfile } from "../../config.ts";
import { slovakLookup } from "../agent/lexicon.ts";
import { vetPracticeDrill, type PracticeWidget, type VettedDrill } from "../core/practice-widgets.ts";
import { checkSlovak } from "../core/slovak-check.ts";

export function vetDrillForActiveLanguage(kind: PracticeWidget, source: string): VettedDrill | null {
	const profile = activeProfile();
	if (profile !== "slovak") return vetPracticeDrill(kind, source);
	const lookup = slovakLookup(profile) ?? undefined;
	return vetPracticeDrill(kind, source, (sentence) => {
		const issue = checkSlovak(sentence, lookup).issues[0];
		return issue ? `${issue.found}${issue.fix ? ` → ${issue.fix}` : ""}: ${issue.why}` : null;
	});
}
