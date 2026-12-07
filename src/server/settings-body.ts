/**
 * The shared settings-PUT body parsers — one seam per settings surface.
 * Extracted verbatim from the per-chat route (default-settings wave,
 * 2026-09-18): identical parse, identical errors. The section parsers
 * (settings-storage wave, 2026-09-19) follow the same house rules.
 *
 * Replace-whole semantics: the client sends the complete desired SECTION;
 * absent fields are absent overrides ({} clears everything). No merges, so
 * a stale client can never resurrect a cleared override. Unknown body keys
 * are dropped (same tolerance as parseSettingsBody) — unknown DISK keys are
 * a different concern and are preserved by the sanitizer (core/settings.ts).
 */

import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import {
	ALARM_TONES,
	DEFAULT_EMERGENCY_HOLD_SECONDS,
	DEFAULT_IDLE_RERING_SECONDS,
	isAlarmDay,
	isAlarmToneId,
	isHexColor,
	isValidTimeString,
	MAX_ALARM_REQUIRED_CORRECT,
	MAX_ALARMS,
	MAX_EMERGENCY_HOLD_SECONDS,
	MAX_IDLE_RERING_SECONDS,
	MIN_ALARM_REQUIRED_CORRECT,
	MIN_EMERGENCY_HOLD_SECONDS,
	MIN_IDLE_RERING_SECONDS,
	normalizeAlarmDays,
	normalizeTimeString,
	NOTIFICATION_SOUND_PRESETS,
	type AlarmSettings,
	type ChatSettings,
	type NotificationSettings,
	type NotificationSoundPreset,
	type WakeAlarm,
} from "../core";
import type {
	AgentSettings,
	AppearanceSettings,
	BackgroundModelRole,
	CompactionSettings,
	DevicesSettings,
	GeneralSettings,
	ModelsSettings,
	RoleModelOverride,
} from "../core/settings.ts";
import {
	BACKGROUND_MODEL_ROLES,
	COMPACTION_THRESHOLD_FLOOR,
	isUsableServerPort,
	MAX_SERVER_PORT,
	MIN_SERVER_PORT,
	MODEL_SLOTS,
	RESERVED_SERVER_PORTS,
	RETIRED_MODEL_ROLES,
} from "../core/settings.ts";
import { RETIRED_TOOL_KEYS, WRITABLE_TOOL_KEYS } from "../core/pending.ts";

/** Parsed-or-rejected — `ok: false` carries the 400's error message. */
export type SettingsBodyResult<T> = { ok: true; settings: T } | { ok: false; error: string };

export function parseSettingsBody(body: unknown): SettingsBodyResult<ChatSettings> {
	if (!body || typeof body !== "object" || Array.isArray(body)) {
		return { ok: false, error: "Invalid JSON body" };
	}
	const raw = body as {
		model?: { provider?: unknown; id?: unknown };
		thinkingLevel?: unknown;
	};
	const settings: ChatSettings = {};
	if (raw.model !== undefined) {
		if (
			typeof raw.model !== "object" ||
			raw.model === null ||
			typeof raw.model.provider !== "string" ||
			typeof raw.model.id !== "string"
		) {
			return { ok: false, error: "model must be {provider, id}" };
		}
		settings.model = { provider: raw.model.provider, id: raw.model.id };
	}
	if (raw.thinkingLevel !== undefined) {
		if (typeof raw.thinkingLevel !== "string") {
			return { ok: false, error: "thinkingLevel must be a string" };
		}
		settings.thinkingLevel = raw.thinkingLevel as ThinkingLevel;
	}
	return { ok: true, settings };
}

// ─── Section parsers (settings-storage wave, 2026-09-19) ────────────────────
// One parser per settings.json section; the route maps the URL section to
// its parser via SETTINGS_SECTIONS below. Same discipline as
// parseSettingsBody: strict on every known field (a bad type/shape is a
// 400, never a silent clamp/drop), unknown keys dropped.

function asRecord(body: unknown): Record<string, unknown> | null {
	if (!body || typeof body !== "object" || Array.isArray(body)) return null;
	return body as Record<string, unknown>;
}

/** general: { autoUpdate?: boolean } */
function parseGeneralSettingsBody(body: unknown): SettingsBodyResult<GeneralSettings> {
	const raw = asRecord(body);
	if (!raw) return { ok: false, error: "Invalid JSON body" };
	const settings: GeneralSettings = {};
	if (raw.autoUpdate !== undefined) {
		if (typeof raw.autoUpdate !== "boolean") {
			return { ok: false, error: "autoUpdate must be a boolean" };
		}
		settings.autoUpdate = raw.autoUpdate;
	}
	return { ok: true, settings };
}

/** agent.models: only the six known background roles; each override's
 *  fields mirror ChatSettings (model pair + independent thinkingLevel). */
function parseRoleOverride(
	value: unknown,
	role: string,
): { ok: true; override: RoleModelOverride } | { ok: false; error: string } {
	const raw = asRecord(value);
	if (!raw) return { ok: false, error: `${role} must be an object` };
	const override: RoleModelOverride = {};
	if (raw.model !== undefined) {
		if (
			typeof raw.model !== "object" ||
			raw.model === null ||
			typeof (raw.model as Record<string, unknown>).provider !== "string" ||
			typeof (raw.model as Record<string, unknown>).id !== "string"
		) {
			return { ok: false, error: `${role}.model must be {provider, id}` };
		}
		override.model = {
			provider: (raw.model as { provider: string }).provider,
			id: (raw.model as { id: string }).id,
		};
	}
	if (raw.thinkingLevel !== undefined) {
		if (typeof raw.thinkingLevel !== "string") {
			return { ok: false, error: `${role}.thinkingLevel must be a string` };
		}
		override.thinkingLevel = raw.thinkingLevel as ThinkingLevel;
	}
	return { ok: true, override };
}

/** A boolean map (tools / prompts switches): every value must be boolean. */
function parseBooleanMap(value: unknown, field: string): { map?: Record<string, boolean>; error?: string } {
	if (value === undefined) return {};
	const raw = asRecord(value);
	if (!raw) return { error: `${field} must be an object` };
	const out: Record<string, boolean> = {};
	for (const [key, entry] of Object.entries(raw)) {
		if (typeof entry !== "boolean") return { error: `${field}.${key} must be a boolean` };
		out[key] = entry;
	}
	return { map: out };
}

/** agent: { models?, tools?, prompts? } — model/thinking validity against
 *  the catalog is checked by the route (validateChatSettings discipline);
 *  prompt switch-on membership is checked by the route (needs the store). */
export function parseAgentSettingsBody(body: unknown): SettingsBodyResult<AgentSettings> {
	const raw = asRecord(body);
	if (!raw) return { ok: false, error: "Invalid JSON body" };
	const settings: AgentSettings = {};
	if (raw.models !== undefined) {
		const models = asRecord(raw.models);
		if (!models) return { ok: false, error: "models must be an object" };
		const known = BACKGROUND_MODEL_ROLES as readonly string[];
		const parsed: NonNullable<AgentSettings["models"]> = {};
		for (const [role, value] of Object.entries(models)) {
			if ((RETIRED_MODEL_ROLES as readonly string[]).includes(role)) continue;
			if (!known.includes(role)) {
				return { ok: false, error: `unknown role "${role}" (supported: ${known.join(", ")})` };
			}
			const override = parseRoleOverride(value, role);
			if (!override.ok) return { ok: false, error: override.error };
			if (Object.keys(override.override).length) parsed[role as BackgroundModelRole] = override.override;
		}
		if (Object.keys(parsed).length) settings.models = parsed;
	}
	const tools = parseBooleanMap(raw.tools, "tools");
	if (tools.error) return { ok: false, error: tools.error };
	if (tools.map) {
		const supported = WRITABLE_TOOL_KEYS as readonly string[];
		const retired = RETIRED_TOOL_KEYS as readonly string[];
		for (const key of Object.keys(tools.map)) {
			if (retired.includes(key)) {
				delete tools.map[key];
				continue;
			}
			if (!supported.includes(key)) {
				return { ok: false, error: `unknown tool "${key}" (supported: ${supported.join(", ")})` };
			}
		}
		settings.tools = tools.map;
	}
	const prompts = parseBooleanMap(raw.prompts, "prompts");
	if (prompts.error) return { ok: false, error: prompts.error };
	if (prompts.map) settings.prompts = prompts.map;
	if (raw.search !== undefined) {
		const search = asRecord(raw.search);
		if (!search) return { ok: false, error: "search must be an object" };
		if (search.engine !== undefined) {
			if (search.engine !== "context" && search.engine !== "tavily" && search.engine !== "brave") {
				return { ok: false, error: 'search.engine must be "context", "tavily", or "brave"' };
			}
			settings.search = { engine: search.engine };
		}
	}
	if (raw.transcription !== undefined) {
		const transcription = asRecord(raw.transcription);
		if (!transcription) return { ok: false, error: "transcription must be an object" };
		if (transcription.engine !== undefined) {
			if (transcription.engine !== "whisper" && transcription.engine !== "elevenlabs") {
				return { ok: false, error: 'transcription.engine must be "whisper" or "elevenlabs"' };
			}
			settings.transcription = { engine: transcription.engine };
		}
	}
	return { ok: true, settings };
}

/** A hex-or-null color field (appearance colors): null = default. */
function parseHexOrNull(value: unknown, field: string): { color?: string | null; error?: string } {
	if (value === null) return { color: null };
	if (typeof value !== "string" || !isHexColor(value)) {
		return { error: `${field} must be a hex color such as #1c1f22, or empty.` };
	}
	return { color: value };
}

/** appearance: { mode?, background?, fontFamily?, proseFontSize?,
 *  sessionNameSerif?, mdRendering? } */
function parseAppearanceSettingsBody(body: unknown): SettingsBodyResult<AppearanceSettings> {
	const raw = asRecord(body);
	if (!raw) return { ok: false, error: "Invalid JSON body" };
	const settings: AppearanceSettings = {};
	if (raw.mode !== undefined) {
		if (raw.mode !== "dark" && raw.mode !== "light") {
			return { ok: false, error: 'mode must be "dark" or "light"' };
		}
		settings.mode = raw.mode;
	}
	if (raw.background !== undefined) {
		const parsed = parseHexOrNull(raw.background, "Background color");
		if (parsed.error) return { ok: false, error: parsed.error };
		settings.background = parsed.color ?? null;
	}
	if (raw.fontFamily !== undefined) {
		if (raw.fontFamily !== null && (typeof raw.fontFamily !== "string" || !raw.fontFamily.trim())) {
			return { ok: false, error: "fontFamily must be a non-empty string or null" };
		}
		settings.fontFamily = raw.fontFamily as string | null;
	}
	if (raw.proseFontSize !== undefined) {
		if (
			typeof raw.proseFontSize !== "number" ||
			!Number.isInteger(raw.proseFontSize) ||
			raw.proseFontSize < 12 ||
			raw.proseFontSize > 24
		) {
			return { ok: false, error: "proseFontSize must be an integer between 12 and 24" };
		}
		settings.proseFontSize = raw.proseFontSize;
	}
	if (raw.sessionNameSerif !== undefined) {
		if (typeof raw.sessionNameSerif !== "boolean") {
			return { ok: false, error: "sessionNameSerif must be a boolean" };
		}
		settings.sessionNameSerif = raw.sessionNameSerif;
	}
	if (raw.mdRendering !== undefined) {
		const md = asRecord(raw.mdRendering);
		if (!md) return { ok: false, error: "mdRendering must be an object" };
		const rendering: NonNullable<AppearanceSettings["mdRendering"]> = {};
		if (md.headingWeight !== undefined) {
			if (
				typeof md.headingWeight !== "number" ||
				!Number.isInteger(md.headingWeight) ||
				md.headingWeight < 100 ||
				md.headingWeight > 900
			) {
				return { ok: false, error: "mdRendering.headingWeight must be an integer between 100 and 900" };
			}
			rendering.headingWeight = md.headingWeight;
		}
		if (md.boldColor !== undefined) {
			const parsed = parseHexOrNull(md.boldColor, "Bold color");
			if (parsed.error) return { ok: false, error: parsed.error };
			rendering.boldColor = parsed.color ?? null;
		}
		if (md.italicColor !== undefined) {
			const parsed = parseHexOrNull(md.italicColor, "Italic color");
			if (parsed.error) return { ok: false, error: parsed.error };
			rendering.italicColor = parsed.color ?? null;
		}
		if (Object.keys(rendering).length) settings.mdRendering = rendering;
	}
	return { ok: true, settings };
}

/** models: { strong?, cheap?, vision? } — the slot tiers (model slots
 *  wave, 2026-09-20). Each slot is the same shape as a role override; a
 *  present-but-empty slot object is rejected (absent slot = unset; say
 *  what you mean). Catalog validity is checked by the route
 *  (validateChatSettings discipline). */
function parseModelsSettingsBody(body: unknown): SettingsBodyResult<ModelsSettings> {
	const raw = asRecord(body);
	if (!raw) return { ok: false, error: "Invalid JSON body" };
	const settings: ModelsSettings = {};
	for (const key of Object.keys(raw)) {
		const known = MODEL_SLOTS as readonly string[];
		if (!known.includes(key)) {
			return { ok: false, error: `unknown slot "${key}" (supported: ${known.join(", ")})` };
		}
		const parsed = parseRoleOverride(raw[key], key);
		if (!parsed.ok) return { ok: false, error: parsed.error };
		// BYOK (owner, 2026-09-22): a slot IS a model choice — no factory
		// floor exists, so a thinkingLevel alone can never run; every slot
		// write must carry the model (the level is an optional rider). An
		// absent slot key clears the tier (replace-whole section).
		if (!parsed.override.model) {
			return {
				ok: false,
				error: `slot "${key}" must set a model (thinkingLevel alone cannot run — absent slot = unset)`,
			};
		}
		settings[key as (typeof MODEL_SLOTS)[number]] = parsed.override;
	}
	return { ok: true, settings };
}

/** compaction (owner round 14): the context-compaction threshold — the
 *  projected-token budget over which a session summarizes its own history
 *  into the compaction marker. Strict write side: a present
 *  thresholdTokens must be a number at or above the floor (the floor is
 *  anti-churn: each compaction keeps a ~20k-token recent tail, so a
 *  smaller threshold would re-summarize the tail it just wrote). Absent =
 *  factory default 150k at resolution. Replace-whole, like every
 *  section. */
function parseCompactionSettingsBody(body: unknown): SettingsBodyResult<CompactionSettings> {
	const raw = asRecord(body);
	if (!raw) return { ok: false, error: "Invalid JSON body" };
	const settings: CompactionSettings = {};
	if (raw.thresholdTokens !== undefined) {
		if (typeof raw.thresholdTokens !== "number" || !Number.isFinite(raw.thresholdTokens)) {
			return { ok: false, error: "thresholdTokens must be a number" };
		}
		const floored = Math.floor(raw.thresholdTokens);
		if (floored < COMPACTION_THRESHOLD_FLOOR) {
			return {
				ok: false,
				error: `thresholdTokens must be at least ${COMPACTION_THRESHOLD_FLOOR} (compaction keeps a ~20k-token recent tail — smaller budgets would churn it)`,
			};
		}
		settings.thresholdTokens = floored;
	}
	return { ok: true, settings };
}

export function parseNotificationSettingsBody(body: unknown): SettingsBodyResult<NotificationSettings> {
	const raw = asRecord(body);
	if (!raw) return { ok: false, error: "Invalid JSON body" };
	const settings: NotificationSettings = {
		enabled: typeof raw.enabled === "boolean" ? raw.enabled : true,
		times: [],
		soundPreset: "chime",
		inAppBanner: typeof raw.inAppBanner === "boolean" ? raw.inAppBanner : true,
		systemNotification: typeof raw.systemNotification === "boolean" ? raw.systemNotification : true,
		smartAutoNudge: typeof raw.smartAutoNudge === "boolean" ? raw.smartAutoNudge : true,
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
	} else {
		settings.times = ["09:00", "18:30"];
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

/** devices: { preferredPort?: number } — the desktop shell reads this section
 *  from settings.json before the server starts, so a save lands on the next
 *  launch. An absent or null port clears back to the factory 31551. */
export function parseDevicesSettingsBody(body: unknown): SettingsBodyResult<DevicesSettings> {
	const raw = asRecord(body);
	if (!raw) return { ok: false, error: "Invalid JSON body" };
	const settings: DevicesSettings = {};
	if (raw.preferredPort !== undefined && raw.preferredPort !== null) {
		if (!isUsableServerPort(raw.preferredPort)) {
			return {
				ok: false,
				error: `preferredPort must be a whole number between ${MIN_SERVER_PORT} and ${MAX_SERVER_PORT}, other than ${RESERVED_SERVER_PORTS.join(", ")} (sign-in listens there)`,
			};
		}
		settings.preferredPort = raw.preferredPort;
	}
	return { ok: true, settings };
}

export function parseAlarmSettingsBody(body: unknown): SettingsBodyResult<AlarmSettings> {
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
		let languageId: string | undefined;
		if (entry.languageId !== undefined && entry.languageId !== null && entry.languageId !== "") {
			if (typeof entry.languageId !== "string" || !/^[a-z][a-z0-9-]{1,31}$/.test(entry.languageId.trim())) {
				return { ok: false, error: `alarms[${index}].languageId must be a language id` };
			}
			languageId = entry.languageId.trim();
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
			...(languageId ? { languageId } : {}),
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

/** The section→parser map for PUT /api/settings/[section] (the route also
 *  carries the special prompts sub-resource). */
export const SETTINGS_SECTIONS = {
	general: parseGeneralSettingsBody,
	chat: parseSettingsBody,
	agent: parseAgentSettingsBody,
	appearance: parseAppearanceSettingsBody,
	compaction: parseCompactionSettingsBody,
	models: parseModelsSettingsBody,
	notifications: parseNotificationSettingsBody,
	alarm: parseAlarmSettingsBody,
	devices: parseDevicesSettingsBody,
} as const;
