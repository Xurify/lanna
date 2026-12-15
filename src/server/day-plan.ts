import { activeProfile, shownProfiles, withProfile } from "../../config.ts";
import type { DayLanguage, LanguageDay } from "../core/day-plan.ts";
import { profileLanguage } from "./active-language.ts";
import { progressSummary, setGoal, setSessionMinutes } from "./lesson.ts";

export function languageDay(tz?: number, now = new Date()): LanguageDay {
	const running = activeProfile();
	const languages: DayLanguage[] = shownProfiles().flatMap((id) => {
		const info = profileLanguage(id);
		if (!info) return [];
		const s = withProfile(id, () => progressSummary(tz, now));
		const setUp = Boolean(s.goal.onboardedAt);
		return [
			{
				id,
				english: info.english,
				endonym: info.endonym,
				running: id === running,
				minutes: s.sessionMinutes,
				goalMinutes: s.goal.minutesPerDay,
				practiced: s.todayMinutes,
				setUp,
				tasks: setUp ? s.plan.tasks : [],
			},
		];
	});
	languages.sort((a, b) => b.minutes - a.minutes || a.english.localeCompare(b.english));
	return {
		minutes: languages.reduce((n, l) => n + l.minutes, 0),
		practiced: languages.reduce((n, l) => n + l.practiced, 0),
		languages,
	};
}

export function setLanguageMinutes(
	minutes: Record<string, number>,
	tz?: number,
	now = new Date(),
	scope: "today" | "daily" | "reset" = "daily",
): LanguageDay {
	const listed = new Set(shownProfiles());
	for (const [id, m] of Object.entries(minutes)) {
		if (!listed.has(id) || typeof m !== "number" || !Number.isFinite(m)) continue;
		withProfile(id, () => {
			setSessionMinutes(scope === "today" ? m : null, tz, now);
			if (scope === "daily") setGoal({ minutesPerDay: m }, tz, now);
		});
	}
	return languageDay(tz, now);
}
