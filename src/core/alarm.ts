import { dayKey } from "./review.ts";
import { isValidTimeString, normalizeTimeString } from "./reminders.ts";

export const ALARM_TONES = ["bright", "bell", "pulse", "custom"] as const;
export type AlarmToneId = (typeof ALARM_TONES)[number];

export type AlarmDay = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const ALARM_DAY_NUMBERS: readonly AlarmDay[] = [0, 1, 2, 3, 4, 5, 6];
export const ALARM_DISPLAY_DAYS: readonly AlarmDay[] = [1, 2, 3, 4, 5, 6, 0];

const SHORT_DAY_NAMES: Record<AlarmDay, string> = {
	0: "Sun",
	1: "Mon",
	2: "Tue",
	3: "Wed",
	4: "Thu",
	5: "Fri",
	6: "Sat",
};

export const MAX_ALARMS = 8;
export const MIN_ALARM_REQUIRED_CORRECT = 3;
export const MAX_ALARM_REQUIRED_CORRECT = 15;
export const DEFAULT_ALARM_REQUIRED_CORRECT = 5;
export const MIN_EMERGENCY_HOLD_SECONDS = 5;
export const MAX_EMERGENCY_HOLD_SECONDS = 20;
export const DEFAULT_EMERGENCY_HOLD_SECONDS = 10;
export const MIN_IDLE_RERING_SECONDS = 15;
export const MAX_IDLE_RERING_SECONDS = 60;
export const DEFAULT_IDLE_RERING_SECONDS = 25;

export interface WakeAlarm {
	id: string;
	time: string;
	enabled: boolean;
	days: AlarmDay[];
	label?: string;
	requiredCorrect: number;
	tone: AlarmToneId;
	gradualRamp: boolean;
}

export interface AlarmSettings {
	alarms: WakeAlarm[];
	emergencyHoldSeconds: number;
	idleReRingSeconds: number;
}

export const DEFAULT_ALARM_SETTINGS: AlarmSettings = {
	alarms: [],
	emergencyHoldSeconds: DEFAULT_EMERGENCY_HOLD_SECONDS,
	idleReRingSeconds: DEFAULT_IDLE_RERING_SECONDS,
};

export interface AlarmOccurrence {
	alarm: WakeAlarm;
	at: Date;
	minutesUntil: number;
}

function clampInteger(value: number, min: number, max: number): number {
	return Math.min(Math.max(Math.round(value), min), max);
}

export function isAlarmToneId(value: unknown): value is AlarmToneId {
	return typeof value === "string" && (ALARM_TONES as readonly string[]).includes(value);
}

export function isAlarmDay(value: unknown): value is AlarmDay {
	return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 6;
}

export function normalizeAlarmDays(rawDays: readonly unknown[]): AlarmDay[] {
	const unique = new Set<AlarmDay>();
	for (const entry of rawDays) {
		if (isAlarmDay(entry)) unique.add(entry);
	}
	return [...unique].sort((left, right) => left - right);
}

export function sanitizeWakeAlarm(raw: unknown, fallbackIndex: number): WakeAlarm | null {
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
	const record = raw as Record<string, unknown>;
	if (typeof record.time !== "string" || !isValidTimeString(record.time)) return null;
	const rawId = typeof record.id === "string" ? record.id.trim().slice(0, 64) : "";
	const id = rawId || `alarm-${fallbackIndex + 1}`;
	const requiredCorrect =
		typeof record.requiredCorrect === "number" && Number.isFinite(record.requiredCorrect)
			? clampInteger(record.requiredCorrect, MIN_ALARM_REQUIRED_CORRECT, MAX_ALARM_REQUIRED_CORRECT)
			: DEFAULT_ALARM_REQUIRED_CORRECT;
	const days = Array.isArray(record.days) ? normalizeAlarmDays(record.days) : [];
	const label = typeof record.label === "string" && record.label.trim() ? record.label.trim().slice(0, 60) : undefined;
	return {
		id,
		time: normalizeTimeString(record.time),
		enabled: typeof record.enabled === "boolean" ? record.enabled : true,
		days,
		...(label ? { label } : {}),
		requiredCorrect,
		tone: isAlarmToneId(record.tone) ? record.tone : "bright",
		gradualRamp: typeof record.gradualRamp === "boolean" ? record.gradualRamp : true,
	};
}

export function sanitizeAlarmSettings(raw: unknown): AlarmSettings {
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
		return { ...DEFAULT_ALARM_SETTINGS, alarms: [] };
	}
	const record = raw as Record<string, unknown>;
	const alarms: WakeAlarm[] = [];
	const seenIds = new Set<string>();
	if (Array.isArray(record.alarms)) {
		for (let index = 0; index < record.alarms.length && alarms.length < MAX_ALARMS; index++) {
			const cleaned = sanitizeWakeAlarm(record.alarms[index], index);
			if (!cleaned || seenIds.has(cleaned.id)) continue;
			seenIds.add(cleaned.id);
			alarms.push(cleaned);
		}
	}
	const emergencyHoldSeconds =
		typeof record.emergencyHoldSeconds === "number" && Number.isFinite(record.emergencyHoldSeconds)
			? clampInteger(record.emergencyHoldSeconds, MIN_EMERGENCY_HOLD_SECONDS, MAX_EMERGENCY_HOLD_SECONDS)
			: DEFAULT_EMERGENCY_HOLD_SECONDS;
	const idleReRingSeconds =
		typeof record.idleReRingSeconds === "number" && Number.isFinite(record.idleReRingSeconds)
			? clampInteger(record.idleReRingSeconds, MIN_IDLE_RERING_SECONDS, MAX_IDLE_RERING_SECONDS)
			: DEFAULT_IDLE_RERING_SECONDS;
	return { alarms, emergencyHoldSeconds, idleReRingSeconds };
}

export function alarmClockString(now: Date): string {
	return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

export function alarmSlotKey(alarm: Pick<WakeAlarm, "id" | "time">, now: Date): string {
	return `${dayKey(now)}:${alarm.id}:${alarm.time}`;
}

export function alarmMatchesMoment(alarm: WakeAlarm, now: Date): boolean {
	if (!alarm.enabled) return false;
	if (alarm.days.length > 0 && !alarm.days.includes(now.getDay() as AlarmDay)) return false;
	return alarm.time === alarmClockString(now);
}

export function findDueAlarm(alarms: readonly WakeAlarm[], firedSlots: readonly string[], now: Date): WakeAlarm | null {
	const fired = new Set(firedSlots);
	for (const alarm of alarms) {
		if (!alarmMatchesMoment(alarm, now)) continue;
		if (fired.has(alarmSlotKey(alarm, now))) continue;
		return alarm;
	}
	return null;
}

export function nextOccurrenceForAlarm(alarm: WakeAlarm, now: Date): AlarmOccurrence | null {
	if (!alarm.enabled || !isValidTimeString(alarm.time)) return null;
	const [hoursPart, minutesPart] = alarm.time.split(":").map(Number);
	const hours = hoursPart ?? 0;
	const minutes = minutesPart ?? 0;
	for (let dayOffset = 0; dayOffset <= 7; dayOffset++) {
		const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, hours, minutes, 0, 0);
		if (candidate.getTime() <= now.getTime()) continue;
		if (alarm.days.length > 0 && !alarm.days.includes(candidate.getDay() as AlarmDay)) continue;
		const minutesUntil = Math.max(1, Math.ceil((candidate.getTime() - now.getTime()) / 60_000));
		return { alarm, at: candidate, minutesUntil };
	}
	return null;
}

export function nextAlarmOccurrence(alarms: readonly WakeAlarm[], now: Date): AlarmOccurrence | null {
	let earliest: AlarmOccurrence | null = null;
	for (const alarm of alarms) {
		const candidate = nextOccurrenceForAlarm(alarm, now);
		if (!candidate) continue;
		if (!earliest || candidate.at.getTime() < earliest.at.getTime()) earliest = candidate;
	}
	return earliest;
}

export function formatAlarmDays(days: readonly AlarmDay[]): string {
	if (days.length === 0 || days.length === 7) return "Every day";
	const sorted = normalizeAlarmDays(days);
	if (sorted.length === 5 && sorted.every((day, index) => day === index + 1)) return "Weekdays";
	if (sorted.length === 2 && sorted[0] === 0 && sorted[1] === 6) return "Weekends";
	const displayOrder = ALARM_DISPLAY_DAYS.filter((day) => sorted.includes(day));
	return displayOrder.map((day) => SHORT_DAY_NAMES[day]).join(", ");
}

export function formatAlarmCountdown(minutesUntil: number): string {
	const safe = Math.max(0, Math.round(minutesUntil));
	if (safe < 1) return "in under a minute";
	if (safe < 60) return `in ${safe} min`;
	const hours = Math.floor(safe / 60);
	const remainder = safe % 60;
	if (hours >= 24) {
		const days = Math.floor(hours / 24);
		const remHours = hours % 24;
		return remHours > 0 ? `in ${days} d ${remHours} h` : `in ${days} d`;
	}
	return remainder > 0 ? `in ${hours} h ${remainder} min` : `in ${hours} h`;
}

export function shortDayLabel(day: AlarmDay): string {
	return SHORT_DAY_NAMES[day];
}

export const HIGH_FREQUENCY_RANK_CUTOFF = 1000;
const IDEAL_MIN_WORDS = 4;
const IDEAL_MAX_WORDS = 10;

export interface AlarmCandidateMeta {
	rank?: number;
	curated?: boolean;
	wordCount: number;
	lapses: number;
	hardWord?: boolean;
	dueIndex: number;
}

export function sentenceWordCount(sentence: string): number {
	const trimmed = sentence.trim();
	if (!trimmed) return 0;
	return trimmed.split(/\s+/).length;
}

function lengthDistance(wordCount: number): number {
	if (wordCount >= IDEAL_MIN_WORDS && wordCount <= IDEAL_MAX_WORDS) return 0;
	if (wordCount < IDEAL_MIN_WORDS) return IDEAL_MIN_WORDS - wordCount;
	return wordCount - IDEAL_MAX_WORDS;
}

export function alarmCandidateTier(meta: AlarmCandidateMeta): 0 | 1 | 2 {
	const isHighFrequency = meta.curated === true || (meta.rank !== undefined && meta.rank <= HIGH_FREQUENCY_RANK_CUTOFF);
	if (isHighFrequency) return 0;
	if (meta.hardWord === true || meta.lapses > 0) return 1;
	return 2;
}

export function compareAlarmCandidates(left: AlarmCandidateMeta, right: AlarmCandidateMeta): number {
	const leftTier = alarmCandidateTier(left);
	const rightTier = alarmCandidateTier(right);
	if (leftTier !== rightTier) return leftTier - rightTier;

	if (leftTier === 0) {
		const leftCurated = left.curated === true ? 0 : 1;
		const rightCurated = right.curated === true ? 0 : 1;
		if (leftCurated !== rightCurated) return leftCurated - rightCurated;

		const leftLengthPenalty = lengthDistance(left.wordCount);
		const rightLengthPenalty = lengthDistance(right.wordCount);
		if (leftLengthPenalty !== rightLengthPenalty) return leftLengthPenalty - rightLengthPenalty;

		const leftRank = left.rank ?? Number.MAX_SAFE_INTEGER;
		const rightRank = right.rank ?? Number.MAX_SAFE_INTEGER;
		if (leftRank !== rightRank) return leftRank - rightRank;

		const leftMissed = left.hardWord === true || left.lapses > 0 ? 0 : 1;
		const rightMissed = right.hardWord === true || right.lapses > 0 ? 0 : 1;
		if (leftMissed !== rightMissed) return leftMissed - rightMissed;
		if (left.lapses !== right.lapses) return right.lapses - left.lapses;
	} else if (leftTier === 1) {
		const leftHard = left.hardWord === true ? 0 : 1;
		const rightHard = right.hardWord === true ? 0 : 1;
		if (leftHard !== rightHard) return leftHard - rightHard;

		if (left.lapses !== right.lapses) return right.lapses - left.lapses;

		const leftLengthPenalty = lengthDistance(left.wordCount);
		const rightLengthPenalty = lengthDistance(right.wordCount);
		if (leftLengthPenalty !== rightLengthPenalty) return leftLengthPenalty - rightLengthPenalty;

		const leftRank = left.rank ?? Number.MAX_SAFE_INTEGER;
		const rightRank = right.rank ?? Number.MAX_SAFE_INTEGER;
		if (leftRank !== rightRank) return leftRank - rightRank;
	} else {
		const leftLengthPenalty = lengthDistance(left.wordCount);
		const rightLengthPenalty = lengthDistance(right.wordCount);
		if (leftLengthPenalty !== rightLengthPenalty) return leftLengthPenalty - rightLengthPenalty;

		const leftRank = left.rank ?? Number.MAX_SAFE_INTEGER;
		const rightRank = right.rank ?? Number.MAX_SAFE_INTEGER;
		if (leftRank !== rightRank) return leftRank - rightRank;
	}

	return left.dueIndex - right.dueIndex;
}
