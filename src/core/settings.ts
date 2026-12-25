import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import { sanitizeAlarmSettings, type AlarmSettings } from "./alarm.ts";
import { readNotificationSettings, type NotificationSettings } from "./reminders.ts";

export const CURRENT_SETTINGS_VERSION = 1;

export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

const LEVELS_BY_PREFERENCE: readonly ThinkingLevel[] = ["medium", "low", "high", "minimal", "xhigh", "max"];

export const MODEL_SLOTS = ["strong", "cheap", "vision"] as const;
export type ModelSlotName = (typeof MODEL_SLOTS)[number];

export interface ModelRef {
	provider: string;
	id: string;
}

export interface ModelChoice {
	model: ModelRef;
	thinkingLevel?: ThinkingLevel;
}

export type ModelsSettings = Partial<Record<ModelSlotName, ModelChoice>>;

export const TRANSCRIPTION_ENGINES = ["whisper", "elevenlabs"] as const;
export type TranscriptionEngineId = (typeof TRANSCRIPTION_ENGINES)[number];

export const SEARCH_ENGINES = ["context", "tavily", "brave"] as const;
export type SearchEngineId = (typeof SEARCH_ENGINES)[number];

export const READING_SIZES = { smallest: 12, standard: 16, largest: 24 } as const;

export const MIN_SERVER_PORT = 1024;
export const MAX_SERVER_PORT = 65535;
// ChatGPT's sign-in page calls back on port 1455.
export const RESERVED_SERVER_PORTS: readonly number[] = [1455];

export interface GeneralSettings {
	autoUpdate?: boolean;
}

export interface TranscriptionSettings {
	engine?: TranscriptionEngineId;
}

export interface ToolSettings {
	research?: boolean;
	pdf?: boolean;
	searchEngine?: SearchEngineId;
}

export interface AppearanceSettings {
	readingSize?: number;
}

export interface DevicesSettings {
	preferredPort?: number;
}

export interface UserSettings {
	version: number;
	general?: GeneralSettings;
	models?: ModelsSettings;
	transcription?: TranscriptionSettings;
	tools?: ToolSettings;
	appearance?: AppearanceSettings;
	notifications?: NotificationSettings;
	alarm?: AlarmSettings;
	devices?: DevicesSettings;
}

type Fields = Record<string, unknown>;
type Refuse = (problem: string) => void;

export function defaultThinkingLevel(supported: readonly ThinkingLevel[]): ThinkingLevel {
	return LEVELS_BY_PREFERENCE.find((level) => supported.includes(level)) ?? supported[0] ?? "off";
}

export function isUsableServerPort(value: unknown): value is number {
	return isWholeNumber(value, MIN_SERVER_PORT, MAX_SERVER_PORT) && !RESERVED_SERVER_PORTS.includes(value);
}

export function readyToChat(models: ModelsSettings | undefined): boolean {
	return Boolean(models?.strong && models.cheap);
}

function isWholeNumber(value: unknown, least: number, most: number): value is number {
	return Number.isInteger(value) && (value as number) >= least && (value as number) <= most;
}

function isFields(value: unknown): value is Fields {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function oneOf<Value extends string>(values: readonly Value[], value: unknown): value is Value {
	return values.includes(value as Value);
}

const SECTIONS = {
	general({ autoUpdate }: Fields, refuse: Refuse): GeneralSettings {
		if (typeof autoUpdate === "boolean") return { autoUpdate };
		if (autoUpdate !== undefined) refuse("autoUpdate must be true or false");
		return {};
	},

	models(fields: Fields, refuse: Refuse): ModelsSettings {
		const models: ModelsSettings = {};
		for (const [slot, choice] of Object.entries(fields)) {
			const model = isFields(choice) && isFields(choice.model) ? choice.model : {};
			if (!oneOf(MODEL_SLOTS, slot)) refuse(`"${slot}" is not one of ${MODEL_SLOTS.join(", ")}`);
			else if (typeof model.provider !== "string" || typeof model.id !== "string") refuse(`${slot} needs a model`);
			else {
				const { thinkingLevel } = choice as Fields;
				const level = oneOf(THINKING_LEVELS, thinkingLevel) ? { thinkingLevel } : {};
				if (thinkingLevel !== undefined && !level.thinkingLevel) refuse(`${slot} has an unknown thinking level`);
				models[slot] = { model: { provider: model.provider, id: model.id }, ...level };
			}
		}
		return models;
	},

	transcription({ engine }: Fields, refuse: Refuse): TranscriptionSettings {
		if (oneOf(TRANSCRIPTION_ENGINES, engine)) return { engine };
		if (engine !== undefined) refuse(`engine must be one of ${TRANSCRIPTION_ENGINES.join(", ")}`);
		return {};
	},

	tools({ research, pdf, searchEngine }: Fields, refuse: Refuse): ToolSettings {
		const tools: ToolSettings = {};
		if (typeof research === "boolean") tools.research = research;
		else if (research !== undefined) refuse("research must be true or false");
		if (typeof pdf === "boolean") tools.pdf = pdf;
		else if (pdf !== undefined) refuse("pdf must be true or false");
		if (oneOf(SEARCH_ENGINES, searchEngine)) tools.searchEngine = searchEngine;
		else if (searchEngine !== undefined) refuse(`searchEngine must be one of ${SEARCH_ENGINES.join(", ")}`);
		return tools;
	},

	appearance({ readingSize }: Fields, refuse: Refuse): AppearanceSettings {
		const { smallest, largest } = READING_SIZES;
		if (isWholeNumber(readingSize, smallest, largest)) return { readingSize };
		if (readingSize !== undefined) refuse(`readingSize must be a whole number from ${smallest} to ${largest}`);
		return {};
	},

	devices({ preferredPort }: Fields, refuse: Refuse): DevicesSettings {
		if (isUsableServerPort(preferredPort)) return { preferredPort };
		if (preferredPort !== undefined && preferredPort !== null)
			refuse(
				`preferredPort must be a whole number between ${MIN_SERVER_PORT} and ${MAX_SERVER_PORT}, other than ${RESERVED_SERVER_PORTS.join(", ")} (sign-in listens there)`,
			);
		return {};
	},
};

export type PlainSection = keyof typeof SECTIONS;

export type ReadResult<Section> = { ok: true; settings: Section } | { ok: false; error: string };

export function parseSection<Name extends PlainSection>(
	name: Name,
	body: unknown,
): ReadResult<ReturnType<(typeof SECTIONS)[Name]>> {
	if (!isFields(body)) return { ok: false, error: "Send the settings as a JSON object" };
	const problems: string[] = [];
	const settings = SECTIONS[name](body, (problem) => problems.push(problem));
	return problems[0] === undefined
		? { ok: true, settings: settings as ReturnType<(typeof SECTIONS)[Name]> }
		: { ok: false, error: problems[0] };
}

const ignore: Refuse = () => {};

function fromOlderVersions(raw: Fields): Fields {
	const agent = isFields(raw.agent) ? raw.agent : {};
	const legacyTools = isFields(agent.tools) ? agent.tools : {};
	const legacySearch = isFields(agent.search) ? agent.search : {};
	const appearance = isFields(raw.appearance) ? raw.appearance : {};
	return {
		...raw,
		transcription: raw.transcription ?? agent.transcription,
		tools: raw.tools ?? {
			research: legacyTools.research,
			pdf: legacyTools.pdf,
			searchEngine: legacySearch.engine,
		},
		appearance: { readingSize: appearance.readingSize ?? appearance.proseFontSize },
	};
}

export function readUserSettings(raw: unknown): UserSettings | null {
	if (!isFields(raw)) return null;
	const stored = fromOlderVersions(raw);
	const version = isWholeNumber(stored.version, 1, Infinity) ? stored.version : CURRENT_SETTINGS_VERSION;
	const settings: UserSettings = { version };
	for (const name of Object.keys(SECTIONS) as PlainSection[]) {
		const section = stored[name];
		const read = isFields(section) ? SECTIONS[name](section, ignore) : {};
		if (Object.keys(read).length > 0) Object.assign(settings, { [name]: read });
	}
	if (isFields(stored.notifications)) settings.notifications = readNotificationSettings(stored.notifications);
	if (isFields(stored.alarm)) settings.alarm = sanitizeAlarmSettings(stored.alarm);
	return settings;
}
