import type { DayLog } from "./daylog.ts";

export const NOTIFICATION_SOUND_PRESETS = ["chime", "bell", "harp", "gentle", "subtle", "custom", "none"] as const;

export type NotificationSoundPreset = (typeof NOTIFICATION_SOUND_PRESETS)[number];

export interface NotificationSettings {
	enabled: boolean;
	times: string[];
	soundPreset: NotificationSoundPreset;
	customSoundName?: string;
	inAppBanner: boolean;
	systemNotification: boolean;
	smartAutoNudge: boolean;
	extraTimesOptIn?: boolean;
	autoScheduleTasks: boolean;
	aiAssisted: boolean;
}

export const DEFAULT_NOTIFICATION_SETTINGS: Required<NotificationSettings> = {
	enabled: true,
	times: [],
	soundPreset: "chime",
	customSoundName: "",
	inAppBanner: true,
	systemNotification: true,
	smartAutoNudge: false,
	extraTimesOptIn: false,
	autoScheduleTasks: true,
	aiAssisted: false,
};

export interface StudyTrendInsights {
	peakHour: number | null;
	peakHours: number[];
	suggestedTimes: string[];
	hourlyDistribution: number[];
	totalSessions: number;
	summary: string;
}

export interface ScheduledNudge {
	id: string;
	time: string;
	source: "scheduled" | "smart_trend" | "evening_deadline" | "deadline_warning" | "streak_saver";
	languageId?: string;
	languageName?: string;
	taskKind?: string;
	taskTitle?: string;
	href?: string;
	title: string;
	message: string;
	urgent?: boolean;
}

interface DayLanguageItem {
	id: string;
	english: string;
	endonym: string;
	running?: boolean;
	minutes: number;
	practiced: number;
	setUp?: boolean;
	tasks?: readonly PlanTaskItem[];
}

const TIME_REGEX = /^(?:[01]?\d|2[0-3]):[0-5]\d$/;

export function isValidTimeString(time: string): boolean {
	return typeof time === "string" && TIME_REGEX.test(time.trim());
}

export function normalizeTimeString(time: string): string {
	const trimmed = time.trim();
	if (!isValidTimeString(trimmed)) return "09:00";
	const [h, m] = trimmed.split(":").map(Number);
	return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function analyzeStudyTrends(
	days: Array<{ entries?: Array<{ time?: string }>; sessions?: Array<{ time?: string }> } | DayLog>,
): StudyTrendInsights {
	const hourly = new Array<number>(24).fill(0);
	let totalSessions = 0;

	for (const day of days) {
		const rawEntries =
			"entries" in day && Array.isArray(day.entries)
				? day.entries
				: "sessions" in day && Array.isArray((day as { sessions?: Array<{ time?: string }> }).sessions)
					? (day as { sessions: Array<{ time?: string }> }).sessions
					: [];
		for (const entry of rawEntries) {
			if (entry?.time && typeof entry.time === "string") {
				const match = entry.time.match(/^(\d{1,2}):(\d{2})$/);
				if (match) {
					const hour = Number(match[1]);
					if (hour >= 0 && hour < 24) {
						hourly[hour] = (hourly[hour] ?? 0) + 1;
						totalSessions++;
					}
				}
			}
		}
	}

	const rankedHours = Array.from({ length: 24 }, (_, i) => i)
		.filter((h) => (hourly[h] ?? 0) > 0)
		.sort((a, b) => (hourly[b] ?? 0) - (hourly[a] ?? 0));

	let suggestedTimes: string[] = [];
	let summary = "";

	if (totalSessions < 3) {
		summary = "After three practice sessions, you’ll see your usual study times here.";
	} else {
		const peaks: number[] = [];
		for (const h of rankedHours) {
			if (peaks.every((p) => Math.abs(p - h) >= 3)) {
				peaks.push(h);
				if (peaks.length >= 2) break;
			}
		}
		peaks.sort((a, b) => a - b);
		suggestedTimes = peaks.map((h) => `${String(h).padStart(2, "0")}:00`);

		const formattedPeaks = peaks.map((h) => `${String(h).padStart(2, "0")}:00`);
		summary = `You study most consistently around ${formattedPeaks.join(" and ")}. (${totalSessions} sessions logged)`;
	}

	return {
		peakHour: rankedHours.length > 0 ? (rankedHours[0] ?? null) : null,
		peakHours: rankedHours.slice(0, 3),
		suggestedTimes,
		hourlyDistribution: hourly,
		totalSessions,
		summary,
	};
}

export interface PlanTaskItem {
	id: string;
	title: string;
	kind?: string;
	href?: string;
	done?: boolean;
}

export function pickNextOptimalTask(tasks: readonly PlanTaskItem[], hour: number): PlanTaskItem | undefined {
	const undone = tasks.filter((t) => !t.done);
	if (undone.length === 0) return undefined;

	const matchesKeywords = (t: PlanTaskItem, keywords: readonly string[]) => {
		const target = `${t.id} ${t.kind ?? ""} ${t.title}`.toLowerCase();
		return keywords.some((kw) => target.includes(kw));
	};

	if (hour < 12) {
		const morningMatch = undone.find((t) => matchesKeywords(t, ["words", "word", "blitz", "flashcard"]));
		if (morningMatch) return morningMatch;
	} else if (hour < 18) {
		const middayMatch = undone.find((t) => matchesKeywords(t, ["lesson", "grammar", "chapter", "unit"]));
		if (middayMatch) return middayMatch;
	} else {
		const eveningMatch = undone.find((t) => matchesKeywords(t, ["listen", "story", "review", "speak"]));
		if (eveningMatch) return eveningMatch;
	}

	return undone[0];
}

export function buildDailyNudges(options: {
	settings: NotificationSettings;
	trends?: StudyTrendInsights;
	dailyGoal?: number;
	todayMinutes?: number;
	tasks?: readonly PlanTaskItem[];
	languageName?: string;
	languages?: readonly DayLanguageItem[];
}): ScheduledNudge[] {
	const { settings } = options;
	if (!settings.enabled) return [];

	const languages = options.languages
		?.filter(
			(language) =>
				language.setUp && language.practiced < language.minutes && language.tasks?.some((task) => !task.done),
		)
		.sort((a, b) => b.minutes - b.practiced - (a.minutes - a.practiced));
	if (languages?.length === 0) return [];
	if (
		!languages &&
		((options.todayMinutes ?? 0) >= (options.dailyGoal ?? 20) || !options.tasks?.some((task) => !task.done))
	)
		return [];

	const slots = new Map<string, ScheduledNudge["source"]>();
	for (const time of settings.times) {
		if (isValidTimeString(time)) slots.set(normalizeTimeString(time), "scheduled");
	}
	if (settings.smartAutoNudge && options.trends && options.trends.totalSessions >= 3) {
		for (const time of options.trends.suggestedTimes) {
			if (!isValidTimeString(time)) continue;
			const normalized = normalizeTimeString(time);
			if (!slots.has(normalized)) slots.set(normalized, "smart_trend");
		}
	}

	return [...slots]
		.sort(([a], [b]) => a.localeCompare(b))
		.flatMap(([time, source], index) => {
			const language = languages?.[index % languages.length];
			const tasks = language?.tasks ?? options.tasks ?? [];
			const task = settings.autoScheduleTasks
				? pickNextOptimalTask(tasks, Number(time.slice(0, 2)))
				: tasks.find((item) => !item.done);
			if (!task) return [];
			const name = language?.english ?? options.languageName;
			return [
				{
					id: `nudge-${source === "scheduled" ? "sched" : "smart"}-${time}`,
					time,
					source,
					languageId: language?.id,
					languageName: language?.endonym ?? name,
					taskKind: task.kind ?? task.id,
					taskTitle: task.title,
					href: task.href,
					title: name ? `${name} practice` : "Practice reminder",
					message: `Up next: ${task.title}`,
				},
			];
		});
}

export function shouldTriggerNudge(options: {
	nudges: readonly ScheduledNudge[];
	firedKeys: readonly string[];
	now: Date;
	dailyGoal: number;
	todayMinutes: number;
}): ScheduledNudge | null {
	const { nudges, firedKeys, now, dailyGoal, todayMinutes } = options;

	const currentHour = now.getHours();
	const currentMinute = now.getMinutes();
	const currentTimeStr = `${String(currentHour).padStart(2, "0")}:${String(currentMinute).padStart(2, "0")}`;

	const firedSet = new Set(firedKeys);

	for (const nudge of nudges) {
		if (nudge.time === currentTimeStr) {
			const slotKey = `${nudge.id}-${nudge.time}`;
			if (!firedSet.has(slotKey) && !firedSet.has(nudge.time)) {
				if (todayMinutes >= dailyGoal) continue;
				return nudge;
			}
		}
	}

	return null;
}

export function readNotificationSettings(raw: Record<string, unknown>): NotificationSettings {
	const out: NotificationSettings = {
		enabled: typeof raw.enabled === "boolean" ? raw.enabled : DEFAULT_NOTIFICATION_SETTINGS.enabled,
		times: Array.isArray(raw.times)
			? raw.times
					.filter((t): t is string => typeof t === "string" && isValidTimeString(t))
					.map(normalizeTimeString)
					.slice(0, 10)
			: [...DEFAULT_NOTIFICATION_SETTINGS.times],
		soundPreset:
			typeof raw.soundPreset === "string" && (NOTIFICATION_SOUND_PRESETS as readonly string[]).includes(raw.soundPreset)
				? (raw.soundPreset as NotificationSoundPreset)
				: DEFAULT_NOTIFICATION_SETTINGS.soundPreset,
		customSoundName:
			typeof raw.customSoundName === "string" && raw.customSoundName.trim()
				? raw.customSoundName.trim().slice(0, 100)
				: undefined,
		inAppBanner: typeof raw.inAppBanner === "boolean" ? raw.inAppBanner : DEFAULT_NOTIFICATION_SETTINGS.inAppBanner,
		systemNotification:
			typeof raw.systemNotification === "boolean"
				? raw.systemNotification
				: DEFAULT_NOTIFICATION_SETTINGS.systemNotification,
		smartAutoNudge: raw.smartAutoNudge === true && raw.extraTimesOptIn === true,
		extraTimesOptIn: raw.extraTimesOptIn === true,
		autoScheduleTasks:
			typeof raw.autoScheduleTasks === "boolean"
				? raw.autoScheduleTasks
				: DEFAULT_NOTIFICATION_SETTINGS.autoScheduleTasks,
		aiAssisted: typeof raw.aiAssisted === "boolean" ? raw.aiAssisted : DEFAULT_NOTIFICATION_SETTINGS.aiAssisted,
	};
	return out;
}
