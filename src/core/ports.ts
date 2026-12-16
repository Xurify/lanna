import type { LannaMessage } from "./chat-messages.ts";
import type { ChatRecord, ChatSettings, ChatSummary, TurnUsage } from "./contracts.ts";
import type { UserSettings } from "./settings.ts";

export interface ChatStore {
	createChat(title: string, kind?: "practice" | "chat", options?: { ephemeral?: boolean }): ChatRecord;
	getChat(id: string): ChatRecord | null;
	listChats(): ChatSummary[];
	saveMessages(id: string, messages: LannaMessage[]): void;
	appendTurnUsage(id: string, entry: TurnUsage): void;
	setTutorUnit(id: string, unit: string): void;
	markTutorCounted(id: string): void;
	saveSettings(id: string, settings: ChatSettings): void;
	renameChat(id: string, title: string): ChatRecord;
	setArchived(id: string, archived: boolean): ChatRecord;
	setEphemeral(id: string, ephemeral: boolean): ChatRecord;
	deleteChat(id: string): boolean;
}

export interface SettingsStore {
	readSettings(): UserSettings | null;
	writeSettings(settings: UserSettings): void;
}

export interface PromptOverrideStore {
	listOverrides(): string[];
	readOverride(segmentPath: string): string | null;
	writeOverride(segmentPath: string, text: string): void;
	deleteOverride(segmentPath: string): void;
}

export interface AuthStore {
	authVars(): Record<string, string>;
	setAuthVar(name: string, value: string): void;
	deleteAuthVar(name: string): void;
}
