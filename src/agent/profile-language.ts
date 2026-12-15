import { activeProfile, readAddedLanguage } from "../../config.ts";
import { languageById, parseLanguageInfo, registerLanguage, type LanguageInfo } from "../core/language.ts";

export function profileLanguage(id: string): LanguageInfo | undefined {
	const known = languageById(id);
	if (known) return known;
	const added = parseLanguageInfo(readAddedLanguage(id));
	if (!added || added.id !== id) return undefined;
	registerLanguage(added);
	return added;
}

export function activeLanguage(): LanguageInfo {
	const id = activeProfile();
	const info = profileLanguage(id);
	if (!info)
		throw new Error(
			`Language "${id}" has no readable language.json. Restore that file, or switch to another language.`,
		);
	return info;
}
