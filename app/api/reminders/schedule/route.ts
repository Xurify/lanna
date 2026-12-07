import { apiRoute, tzOf } from "@/src/server/api-route";
import { shownProfiles } from "@/config";
import { languageDay } from "@/src/server/day-plan";
import { dayLogDays } from "@/src/server/daylog";
import { withProfile } from "@/src/server/language";
import { progressSummary } from "@/src/server/lesson";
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
	streak: number;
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

	const profiles = shownProfiles();
	const allDays: DayLog[] = [];
	for (const pid of profiles) {
		const days = withProfile(pid, () => dayLogDays(todayIso, tz, 30));
		allDays.push(...days);
	}
	const trends = analyzeStudyTrends(allDays);

	const dayPlan = languageDay(tz);
	const activeSummary = progressSummary(tz);

	const schedule = buildDailyNudges({
		settings,
		trends,
		dailyGoal: dayPlan.minutes,
		todayMinutes: dayPlan.practiced,
		tasks: activeSummary.plan?.tasks ?? [],
		languageName: dayPlan.languages.find((l) => l.running)?.english ?? "your language",
		languages: dayPlan.languages,
	});

	const response: ReminderScheduleResponse = {
		settings,
		trends,
		schedule,
		todayMinutes: dayPlan.practiced,
		dailyGoal: dayPlan.minutes,
		streak: activeSummary.streak?.days ?? 0,
		languages: dayPlan.languages,
	};

	return Response.json(response);
});
