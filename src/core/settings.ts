import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import { AUTH_PROVIDER_KEYS } from "./auth-keys.ts";
import type { ModelRole } from "../../config.ts";
import type { SearchEngineId } from "./search.ts";
import {
	DEFAULT_NOTIFICATION_SETTINGS,
	NOTIFICATION_SOUND_PRESETS,
	isValidTimeString,
	normalizeTimeString,
	type NotificationSettings,
	type NotificationSoundPreset,
} from "./reminders.ts";
import { DEFAULT_ALARM_SETTINGS, sanitizeAlarmSettings, type AlarmSettings } from "./alarm.ts";

export const CURRENT_SETTINGS_VERSION = 1;

export const BACKGROUND_MODEL_ROLES = ["researcher"] as const;

export const RETIRED_MODEL_ROLES = ["visualMaker"] as const;

export type BackgroundModelRole = (typeof BACKGROUND_MODEL_ROLES)[number];

export interface RoleModelOverride {
	model?: { provider: string; id: string };
	thinkingLevel?: ThinkingLevel;
}

export const MODEL_SLOTS = ["strong", "cheap", "vision"] as const;
export type ModelSlotName = (typeof MODEL_SLOTS)[number];

export const DEFAULT_THINKING_ORDER = [
	"medium",
	"low",
	"high",
	"minimal",
	"xhigh",
	"max",
] as const satisfies readonly ThinkingLevel[];

const MODELS_NOT_CONFIGURED_CODE = "models_not_configured" as const;
interface ModelsNotConfigured {
	error: string;
	code: typeof MODELS_NOT_CONFIGURED_CODE;
	missing: ModelSlotName[];
}
export function modelsNotConfigured(missing: ModelSlotName[]): ModelsNotConfigured {
	return {
		error: "No model configured — set up your models first",
		code: MODELS_NOT_CONFIGURED_CODE,
		missing,
	};
}

export function isModelsRefusal(error: string | undefined): boolean {
	return !!error && error.startsWith(modelsNotConfigured([]).error);
}
export const PROVIDER_KEY_MISSING_CODE = "provider_key_missing" as const;
interface ProviderKeyMissing {
	error: string;
	code: typeof PROVIDER_KEY_MISSING_CODE;
	provider: string;
	slots: ModelSlotName[];
}
const PROVIDER_KEY_MISSING_TAIL = "key is set — add one in Settings → API keys";
export function providerKeyMissing(provider: string, slots: ModelSlotName[]): ProviderKeyMissing {
	const label = AUTH_PROVIDER_KEYS.find((p) => p.id === provider)?.label ?? provider;
	return {
		error: `No ${label} ${PROVIDER_KEY_MISSING_TAIL}`,
		code: PROVIDER_KEY_MISSING_CODE,
		provider,
		slots,
	};
}
export function isProviderKeyRefusal(error: string | undefined): boolean {
	return !!error && error.endsWith(PROVIDER_KEY_MISSING_TAIL);
}
export interface ModelSlot {
	model?: { provider: string; id: string };
	thinkingLevel?: ThinkingLevel;
}

export interface ModelsSettings {
	strong?: ModelSlot;
	cheap?: ModelSlot;
	vision?: ModelSlot;
}

export function slotsConfigured(models: ModelsSettings | undefined): boolean {
	return Boolean(models?.strong?.model && models?.cheap?.model && models?.vision?.model);
}

export const ROLE_SLOT: Readonly<Record<ModelRole, ModelSlotName>> = {
	prober: "strong",
	teacher: "strong",
	researcher: "cheap",
	pdfReader: "vision",
};

export interface GeneralSettings {
	autoUpdate?: boolean;
}

// Port 1455 is the callback that ChatGPT sign-in uses.
export const MIN_SERVER_PORT = 1024;
export const MAX_SERVER_PORT = 65535;
export const RESERVED_SERVER_PORTS: readonly number[] = [1455];

export function isUsableServerPort(value: unknown): value is number {
	return (
		typeof value === "number" &&
		Number.isInteger(value) &&
		value >= MIN_SERVER_PORT &&
		value <= MAX_SERVER_PORT &&
		!RESERVED_SERVER_PORTS.includes(value)
	);
}

export interface DevicesSettings {
	preferredPort?: number;
}

export const TRANSCRIPTION_ENGINES = ["whisper", "elevenlabs"] as const;
export type TranscriptionEngineId = (typeof TRANSCRIPTION_ENGINES)[number];

export interface AgentSettings {
	models?: Partial<Record<BackgroundModelRole, RoleModelOverride>>;
	tools?: Record<string, boolean>;
	search?: { engine?: SearchEngineId };
	transcription?: { engine?: TranscriptionEngineId };
	prompts?: Record<string, boolean>;
}

export interface MdRenderingSettings {
	headingWeight?: number;
	boldColor?: string | null;
	italicColor?: string | null;
}

export interface AppearanceSettings {
	mode?: "dark" | "light";
	background?: string | null;
	fontFamily?: string | null;
	proseFontSize?: number;
	sessionNameSerif?: boolean;
	mdRendering?: MdRenderingSettings;
}

export interface CompactionSettings {
	thresholdTokens?: number;
}

export interface UserSettings {
	version: number;
	general?: GeneralSettings;
	agent?: AgentSettings;
	models?: ModelsSettings;
	appearance?: AppearanceSettings;
	compaction?: CompactionSettings;
	notifications?: NotificationSettings;
	alarm?: AlarmSettings;
	devices?: DevicesSettings;
	[key: string]: unknown;
}

export interface FactorySettings {
	version: number;
	general: Required<GeneralSettings>;
	appearance: {
		mode: "dark" | "light";
		background: string | null;
		fontFamily: string | null;
		proseFontSize: number;
		sessionNameSerif: boolean;
		mdRendering: {
			headingWeight: number;
			boldColor: string | null;
			italicColor: string | null;
		};
	};
	compaction: Required<CompactionSettings>;
	notifications: Required<NotificationSettings>;
	alarm: AlarmSettings;
}

export const FACTORY_SETTINGS: FactorySettings = {
	version: CURRENT_SETTINGS_VERSION,
	general: { autoUpdate: true },
	appearance: {
		mode: "dark",
		background: null,
		fontFamily: null,
		proseFontSize: 16,
		sessionNameSerif: false,
		mdRendering: { headingWeight: 600, boldColor: null, italicColor: null },
	},
	compaction: { thresholdTokens: 150_000 },
	notifications: DEFAULT_NOTIFICATION_SETTINGS,
	alarm: DEFAULT_ALARM_SETTINGS,
};

const PROSE_FONT_MIN = 12;
const PROSE_FONT_MAX = 24;

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

export function isHexColor(value: string): boolean {
	return /^#[0-9a-fA-F]{3}$/.test(value) || /^#[0-9a-fA-F]{6}$/.test(value);
}

function sanitizeHexOrNull(value: unknown): string | null {
	if (value === null) return null;
	if (typeof value === "string" && isHexColor(value)) return value;
	return null;
}

const boolOrDrop = (value: unknown): boolean | undefined => (typeof value === "boolean" ? value : undefined);

function sanitizeGeneral(raw: Record<string, unknown>): GeneralSettings {
	const out: GeneralSettings = {};
	const autoUpdate = boolOrDrop(raw.autoUpdate);
	if (autoUpdate !== undefined) out.autoUpdate = autoUpdate;
	return out;
}

function sanitizeDevices(raw: Record<string, unknown>): DevicesSettings {
	const out: DevicesSettings = {};
	if (isUsableServerPort(raw.preferredPort)) out.preferredPort = raw.preferredPort;
	return out;
}

const THINKING_LEVELS: readonly ThinkingLevel[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

function sanitizeRoleOverride(raw: unknown): RoleModelOverride | undefined {
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return undefined;
	const r = raw as Record<string, unknown>;
	const out: RoleModelOverride = {};
	if (
		typeof r.model === "object" &&
		r.model !== null &&
		!Array.isArray(r.model) &&
		typeof (r.model as Record<string, unknown>).provider === "string" &&
		typeof (r.model as Record<string, unknown>).id === "string"
	) {
		out.model = {
			provider: (r.model as { provider: string }).provider,
			id: (r.model as { id: string }).id,
		};
	}
	if (typeof r.thinkingLevel === "string" && THINKING_LEVELS.includes(r.thinkingLevel as ThinkingLevel)) {
		out.thinkingLevel = r.thinkingLevel as ThinkingLevel;
	}
	return Object.keys(out).length ? out : undefined;
}

function sanitizeModels(raw: Record<string, unknown>): ModelsSettings {
	const out: ModelsSettings = {};
	for (const slot of MODEL_SLOTS) {
		const cleaned = sanitizeRoleOverride(raw[slot]);
		if (cleaned) out[slot] = cleaned;
	}
	return out;
}

function sanitizeBooleanMap(raw: unknown): Record<string, boolean> | undefined {
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return undefined;
	const out: Record<string, boolean> = {};
	for (const [key, value] of Object.entries(raw)) {
		if (typeof value === "boolean") out[key] = value;
	}
	return Object.keys(out).length ? out : undefined;
}

function sanitizeAgent(raw: Record<string, unknown>): AgentSettings {
	const out: AgentSettings = {};
	if (raw.models !== null && typeof raw.models === "object" && !Array.isArray(raw.models)) {
		const models: Partial<Record<BackgroundModelRole, RoleModelOverride>> = {};
		for (const [role, override] of Object.entries(raw.models as Record<string, unknown>)) {
			if ((BACKGROUND_MODEL_ROLES as readonly string[]).includes(role)) {
				const cleaned = sanitizeRoleOverride(override);
				if (cleaned) models[role as BackgroundModelRole] = cleaned;
			}
		}
		if (Object.keys(models).length) out.models = models;
	}
	const tools = sanitizeBooleanMap(raw.tools);
	if (tools) out.tools = tools;
	const prompts = sanitizeBooleanMap(raw.prompts);
	if (prompts) out.prompts = prompts;
	if (raw.search !== null && typeof raw.search === "object" && !Array.isArray(raw.search)) {
		const engine = (raw.search as Record<string, unknown>).engine;
		if (engine === "context" || engine === "tavily" || engine === "brave") out.search = { engine };
	}
	if (raw.transcription !== null && typeof raw.transcription === "object" && !Array.isArray(raw.transcription)) {
		const engine = (raw.transcription as Record<string, unknown>).engine;
		if (engine === "whisper" || engine === "elevenlabs") out.transcription = { engine };
	}
	return out;
}

function sanitizeMdRendering(raw: unknown): MdRenderingSettings {
	const out: MdRenderingSettings = {};
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return out;
	const r = raw as Record<string, unknown>;
	if (typeof r.headingWeight === "number" && Number.isFinite(r.headingWeight)) {
		out.headingWeight = clamp(Math.round(r.headingWeight), 100, 900);
	}
	if (r.boldColor !== undefined) out.boldColor = sanitizeHexOrNull(r.boldColor);
	if (r.italicColor !== undefined) out.italicColor = sanitizeHexOrNull(r.italicColor);
	return out;
}

function sanitizeAppearance(raw: Record<string, unknown>): AppearanceSettings {
	const out: AppearanceSettings = {};
	if (raw.mode === "dark" || raw.mode === "light") out.mode = raw.mode;
	if (raw.background !== undefined) out.background = sanitizeHexOrNull(raw.background);
	if (raw.fontFamily !== undefined) {
		out.fontFamily = typeof raw.fontFamily === "string" && raw.fontFamily.trim() ? raw.fontFamily : null;
	}
	if (typeof raw.proseFontSize === "number" && Number.isFinite(raw.proseFontSize)) {
		out.proseFontSize = clamp(Math.round(raw.proseFontSize), PROSE_FONT_MIN, PROSE_FONT_MAX);
	}
	const sessionNameSerif = boolOrDrop(raw.sessionNameSerif);
	if (sessionNameSerif !== undefined) out.sessionNameSerif = sessionNameSerif;
	if (raw.mdRendering !== undefined) out.mdRendering = sanitizeMdRendering(raw.mdRendering);
	return out;
}

export const COMPACTION_THRESHOLD_FLOOR = 32_000;

function sanitizeCompaction(raw: Record<string, unknown>): CompactionSettings {
	const out: CompactionSettings = {};
	const rawTokens = raw.thresholdTokens;
	if (typeof rawTokens === "number" && Number.isFinite(rawTokens) && rawTokens > 0) {
		out.thresholdTokens = Math.max(COMPACTION_THRESHOLD_FLOOR, Math.floor(rawTokens));
	}
	return out;
}

function sanitizeNotifications(raw: Record<string, unknown>): NotificationSettings {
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
		smartAutoNudge:
			typeof raw.smartAutoNudge === "boolean" ? raw.smartAutoNudge : DEFAULT_NOTIFICATION_SETTINGS.smartAutoNudge,
		autoScheduleTasks:
			typeof raw.autoScheduleTasks === "boolean"
				? raw.autoScheduleTasks
				: DEFAULT_NOTIFICATION_SETTINGS.autoScheduleTasks,
		aiAssisted: typeof raw.aiAssisted === "boolean" ? raw.aiAssisted : DEFAULT_NOTIFICATION_SETTINGS.aiAssisted,
	};
	return out;
}

export function sanitizeUserSettings(raw: unknown): UserSettings | null {
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
	const r = raw as Record<string, unknown>;
	const out: UserSettings = {
		version:
			typeof r.version === "number" && Number.isInteger(r.version) && r.version >= 1
				? r.version
				: CURRENT_SETTINGS_VERSION,
	};
	if (r.general !== null && typeof r.general === "object" && !Array.isArray(r.general)) {
		out.general = sanitizeGeneral(r.general as Record<string, unknown>);
	}
	if (r.agent !== null && typeof r.agent === "object" && !Array.isArray(r.agent)) {
		out.agent = sanitizeAgent(r.agent as Record<string, unknown>);
	}
	if (r.appearance !== null && typeof r.appearance === "object" && !Array.isArray(r.appearance)) {
		out.appearance = sanitizeAppearance(r.appearance as Record<string, unknown>);
	}
	if (r.models !== null && typeof r.models === "object" && !Array.isArray(r.models)) {
		const models = sanitizeModels(r.models as Record<string, unknown>);
		if (Object.keys(models).length) out.models = models;
	}
	if (r.compaction !== undefined && r.compaction !== null && typeof r.compaction === "object") {
		out.compaction = sanitizeCompaction(r.compaction as Record<string, unknown>);
	}
	if (
		r.notifications !== undefined &&
		r.notifications !== null &&
		typeof r.notifications === "object" &&
		!Array.isArray(r.notifications)
	) {
		out.notifications = sanitizeNotifications(r.notifications as Record<string, unknown>);
	}
	if (r.alarm !== undefined && r.alarm !== null && typeof r.alarm === "object" && !Array.isArray(r.alarm)) {
		out.alarm = sanitizeAlarmSettings(r.alarm);
	}
	if (r.devices !== undefined && r.devices !== null && typeof r.devices === "object" && !Array.isArray(r.devices)) {
		out.devices = sanitizeDevices(r.devices as Record<string, unknown>);
	}
	for (const [key, value] of Object.entries(r)) {
		if (key === "chat") continue;
		if (!(key in out)) out[key] = value;
	}
	return out;
}
