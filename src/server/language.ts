import fs from "node:fs";
import {
	activeProfile,
	curriculumFile,
	shownProfiles,
	switchProfile,
	withProfile,
	type LanguageProfile,
} from "../../config.ts";
import type { LanguageInfo } from "../core/language.ts";
import { activeLanguage, profileLanguage } from "./active-language.ts";
import { languageRemovable } from "./language-add.ts";

export { activeProfile, withProfile };

interface ProfileStatus {
	active: LanguageProfile;
	language: LanguageInfo;
	profiles: Array<{
		id: LanguageProfile;
		tag: string;
		endonym: string;
		english: string;
		lexicon: boolean;
		removable: boolean;
	}>;
}

export function profileStatus(): ProfileStatus {
	return {
		active: activeProfile(),
		language: activeLanguage(),
		profiles: shownProfiles().flatMap((id) => {
			const info = profileLanguage(id);
			if (!info) return [];
			return [
				{
					id,
					tag: info.tag,
					endonym: info.endonym,
					english: info.english,
					lexicon: fs.existsSync(curriculumFile(id, "lexicon.json")),
					removable: languageRemovable(id),
				},
			];
		}),
	};
}

export function selectProfile(profile: LanguageProfile): ProfileStatus {
	switchProfile(profile);
	return withProfile(profile, profileStatus);
}
