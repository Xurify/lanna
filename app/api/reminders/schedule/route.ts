import { apiRoute, tzOf } from "@/src/server/api-route";
import { languageDay } from "@/src/server/day-plan";
import { dayLogDays } from "@/src/server/daylog";
import { withProfile } from "@/src/server/language";
import { readSettingsRecord } from "@/src/server/route-stores";
import {
	analyzeStudyTrends,
	buildDailyNudges,
	DEFAULT_NOTIFICATION_SETTINGS,
	type DayLanguage,
	type DayLog,
	type NotificationSettings,
	type ScheduledNudge,
	type StudyTrendInsights,
} from "@/src/core";

export const dynamic = "force-dynamic";

export interface ReminderScheduleResponse {
	settings: NotificationSettings;
	trends: StudyTrendInsights;
	schedule: ScheduledNudge[];
	todayMinutes: number;
	dailyGoal: number;
	languages?: DayLanguage[];
}

export const GET = apiRoute(async function GET(req: Request) {
	const tz = tzOf(req) ?? 0;
	const todayIso = new Date(Date.now() - tz * 60_000).toISOString().slice(0, 10);

	const settingsRecord = readSettingsRecord();
	const settings: NotificationSettings = {
		...DEFAULT_NOTIFICATION_SETTINGS,
		...(settingsRecord?.notifications ?? {}),
	};

	const query = new URL(req.url).searchParams;
	const hidden = new Set(query.getAll("hidden"));
	const scheduleOnly = query.get("scheduleOnly") === "1";
	const hasSlots = settings.enabled && (settings.times.length > 0 || settings.smartAutoNudge);
	const languages =
		scheduleOnly && !hasSlots
			? []
			: languageDay(tz).languages.filter((language) => language.setUp && !hidden.has(language.id));
	const allDays: DayLog[] = [];
	if (settings.smartAutoNudge || !scheduleOnly) {
		for (const { id } of languages) {
			allDays.push(...withProfile(id, () => dayLogDays(todayIso, tz, 30)));
		}
	}
	const trends = analyzeStudyTrends(allDays);

	const schedule = buildDailyNudges({ settings, trends, languages });
	const response: ReminderScheduleResponse = {
		settings,
		trends,
		schedule,
		todayMinutes: languages.reduce((sum, language) => sum + Math.min(language.practiced, language.minutes), 0),
		dailyGoal: languages.reduce((sum, language) => sum + language.minutes, 0),
		languages,
	};

	return Response.json(response);
});
