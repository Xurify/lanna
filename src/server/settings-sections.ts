import {
	ALARM_TONES,
	DEFAULT_EMERGENCY_HOLD_SECONDS,
	DEFAULT_IDLE_RERING_SECONDS,
	isAlarmDay,
	isAlarmToneId,
	isValidTimeString,
	MAX_ALARM_REQUIRED_CORRECT,
	MAX_ALARMS,
	MAX_EMERGENCY_HOLD_SECONDS,
	MAX_IDLE_RERING_SECONDS,
	MIN_ALARM_REQUIRED_CORRECT,
	MIN_EMERGENCY_HOLD_SECONDS,
	MIN_IDLE_RERING_SECONDS,
	MODEL_SLOTS,
	normalizeAlarmDays,
	normalizeTimeString,
	NOTIFICATION_SOUND_PRESETS,
	parseSection,
	type AlarmSettings,
	type ModelsSettings,
	type NotificationSettings,
	type NotificationSoundPreset,
	type ReadResult,
	type UserSettings,
	type WakeAlarm,
} from "../core";
import { piModels } from "../agent/models.ts";
import { emit } from "../core/events.ts";
import { readSettings, writeSettings } from "../store/settings.ts";

function asRecord(body: unknown): Record<string, unknown> | null {
	if (!body || typeof body !== "object" || Array.isArray(body)) return null;
	return body as Record<string, unknown>;
}

export function parseNotificationSettingsBody(body: unknown): ReadResult<NotificationSettings> {
	const raw = asRecord(body);
	if (!raw) return { ok: false, error: "Invalid JSON body" };
	const settings: NotificationSettings = {
		enabled: typeof raw.enabled === "boolean" ? raw.enabled : true,
		times: [],
		soundPreset: "chime",
		inAppBanner: typeof raw.inAppBanner === "boolean" ? raw.inAppBanner : true,
		systemNotification: typeof raw.systemNotification === "boolean" ? raw.systemNotification : true,
		smartAutoNudge: raw.smartAutoNudge === true,
		extraTimesOptIn: raw.smartAutoNudge === true,
		autoScheduleTasks: typeof raw.autoScheduleTasks === "boolean" ? raw.autoScheduleTasks : true,
		aiAssisted: typeof raw.aiAssisted === "boolean" ? raw.aiAssisted : false,
	};
	if (raw.times !== undefined) {
		if (!Array.isArray(raw.times)) {
			return { ok: false, error: "times must be an array of HH:MM strings" };
		}
		for (const t of raw.times) {
			if (typeof t !== "string" || !isValidTimeString(t)) {
				return { ok: false, error: `Invalid time format "${t}" (expected HH:MM)` };
			}
			settings.times.push(normalizeTimeString(t));
		}
	}
	if (raw.soundPreset !== undefined) {
		if (
			typeof raw.soundPreset !== "string" ||
			!(NOTIFICATION_SOUND_PRESETS as readonly string[]).includes(raw.soundPreset)
		) {
			return {
				ok: false,
				error: `soundPreset must be one of: ${(NOTIFICATION_SOUND_PRESETS as readonly string[]).join(", ")}`,
			};
		}
		settings.soundPreset = raw.soundPreset as NotificationSoundPreset;
	}
	if (raw.customSoundName !== undefined) {
		if (typeof raw.customSoundName !== "string") {
			return { ok: false, error: "customSoundName must be a string" };
		}
		settings.customSoundName = raw.customSoundName.trim().slice(0, 100);
	}
	return { ok: true, settings };
}

export function parseAlarmSettingsBody(body: unknown): ReadResult<AlarmSettings> {
	const raw = asRecord(body);
	if (!raw) return { ok: false, error: "Invalid JSON body" };
	if (!Array.isArray(raw.alarms)) {
		return { ok: false, error: "alarms must be an array" };
	}
	if (raw.alarms.length > MAX_ALARMS) {
		return { ok: false, error: `At most ${MAX_ALARMS} wake-up alarms are allowed` };
	}
	const alarms: WakeAlarm[] = [];
	const seenIds = new Set<string>();
	for (let index = 0; index < raw.alarms.length; index++) {
		const entry = asRecord(raw.alarms[index]);
		if (!entry) return { ok: false, error: `alarms[${index}] must be an object` };
		if (typeof entry.id !== "string" || !entry.id.trim()) {
			return { ok: false, error: `alarms[${index}].id must be a non-empty string` };
		}
		const id = entry.id.trim().slice(0, 64);
		if (seenIds.has(id)) return { ok: false, error: `Duplicate alarm id "${id}"` };
		seenIds.add(id);
		if (typeof entry.time !== "string" || !isValidTimeString(entry.time)) {
			return { ok: false, error: `Invalid alarm time "${String(entry.time)}" (expected HH:MM)` };
		}
		if (typeof entry.enabled !== "boolean") {
			return { ok: false, error: `alarms[${index}].enabled must be a boolean` };
		}
		if (!Array.isArray(entry.days) || !entry.days.every((day) => isAlarmDay(day))) {
			return { ok: false, error: `alarms[${index}].days must be an array of weekday numbers 0-6` };
		}
		if (
			typeof entry.requiredCorrect !== "number" ||
			!Number.isInteger(entry.requiredCorrect) ||
			entry.requiredCorrect < MIN_ALARM_REQUIRED_CORRECT ||
			entry.requiredCorrect > MAX_ALARM_REQUIRED_CORRECT
		) {
			return {
				ok: false,
				error: `alarms[${index}].requiredCorrect must be an integer between ${MIN_ALARM_REQUIRED_CORRECT} and ${MAX_ALARM_REQUIRED_CORRECT}`,
			};
		}
		if (!isAlarmToneId(entry.tone)) {
			return { ok: false, error: `alarms[${index}].tone must be one of: ${ALARM_TONES.join(", ")}` };
		}
		if (typeof entry.gradualRamp !== "boolean") {
			return { ok: false, error: `alarms[${index}].gradualRamp must be a boolean` };
		}
		let label: string | undefined;
		if (entry.label !== undefined && entry.label !== null) {
			if (typeof entry.label !== "string") {
				return { ok: false, error: `alarms[${index}].label must be a string` };
			}
			const trimmed = entry.label.trim().slice(0, 60);
			if (trimmed) label = trimmed;
		}
		alarms.push({
			id,
			time: normalizeTimeString(entry.time),
			enabled: entry.enabled,
			days: normalizeAlarmDays(entry.days),
			...(label ? { label } : {}),
			requiredCorrect: entry.requiredCorrect,
			tone: entry.tone,
			gradualRamp: entry.gradualRamp,
		});
	}

	let emergencyHoldSeconds = DEFAULT_EMERGENCY_HOLD_SECONDS;
	if (raw.emergencyHoldSeconds !== undefined) {
		if (
			typeof raw.emergencyHoldSeconds !== "number" ||
			!Number.isInteger(raw.emergencyHoldSeconds) ||
			raw.emergencyHoldSeconds < MIN_EMERGENCY_HOLD_SECONDS ||
			raw.emergencyHoldSeconds > MAX_EMERGENCY_HOLD_SECONDS
		) {
			return {
				ok: false,
				error: `emergencyHoldSeconds must be an integer between ${MIN_EMERGENCY_HOLD_SECONDS} and ${MAX_EMERGENCY_HOLD_SECONDS}`,
			};
		}
		emergencyHoldSeconds = raw.emergencyHoldSeconds;
	}

	let idleReRingSeconds = DEFAULT_IDLE_RERING_SECONDS;
	if (raw.idleReRingSeconds !== undefined) {
		if (
			typeof raw.idleReRingSeconds !== "number" ||
			!Number.isInteger(raw.idleReRingSeconds) ||
			raw.idleReRingSeconds < MIN_IDLE_RERING_SECONDS ||
			raw.idleReRingSeconds > MAX_IDLE_RERING_SECONDS
		) {
			return {
				ok: false,
				error: `idleReRingSeconds must be an integer between ${MIN_IDLE_RERING_SECONDS} and ${MAX_IDLE_RERING_SECONDS}`,
			};
		}
		idleReRingSeconds = raw.idleReRingSeconds;
	}

	return { ok: true, settings: { alarms, emergencyHoldSeconds, idleReRingSeconds } };
}

function parseModels(body: unknown): ReadResult<ModelsSettings> {
	const parsed = parseSection("models", body);
	if (!parsed.ok) return parsed;
	for (const slot of MODEL_SLOTS) {
		const model = parsed.settings[slot]?.model;
		if (model && !piModels().getModel(model.provider, model.id))
			return { ok: false, error: `There is no model "${model.id}" from ${model.provider}` };
	}
	return parsed;
}

const PARSERS = {
	general: (body: unknown) => parseSection("general", body),
	models: parseModels,
	transcription: (body: unknown) => parseSection("transcription", body),
	tools: (body: unknown) => parseSection("tools", body),
	appearance: (body: unknown) => parseSection("appearance", body),
	notifications: parseNotificationSettingsBody,
	alarm: parseAlarmSettingsBody,
	devices: (body: unknown) => parseSection("devices", body),
};

type SectionName = keyof typeof PARSERS;

export function isSectionName(name: string): name is SectionName {
	return Object.hasOwn(PARSERS, name);
}

export function saveSection(name: SectionName, body: unknown): ReadResult<UserSettings> {
	const parsed = PARSERS[name](body);
	if (!parsed.ok) return parsed;
	const settings = writeSettings({ ...(readSettings() ?? { version: 1 }), [name]: parsed.settings });
	if (name === "notifications") emit("reminders-changed", {});
	return { ok: true, settings };
}
