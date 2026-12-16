import * as fs from "node:fs";
import * as path from "node:path";
import { PATHS } from "../../config.ts";
import type { LannaMessage } from "../core/chat-messages.ts";
import { CURRENT_CHAT_VERSION } from "../core/contracts.ts";
import type { ChatRecord, ChatSettings, ChatSummary, TurnUsage } from "../core/contracts.ts";
import { emit } from "../core/events.ts";
import type { ChatStore } from "../core/ports.ts";
import { processWide } from "../core/process-wide.ts";
import { preserveCorrupt, readTextIfPresent, writeFileAtomic } from "./atomic-file.ts";
import { sameStat, statFile, type FileStatSignature } from "./file-cache.ts";

interface CachedChatSummary {
	stat: FileStatSignature;
	summary: ChatSummary | null;
}

interface CachedChatList {
	dirMtimeNs: bigint;
	fileCount: number;
	summaries: ChatSummary[];
}

const summaryCache = processWide("store.chats.summaries", () => new Map<string, CachedChatSummary>());
const listCache = processWide("store.chats.lists", () => new Map<string, CachedChatList>());

function chatFile(id: string): string {
	if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error(`Invalid chat id: ${id}`);
	return path.join(PATHS.chats, `${id}.json`);
}

function projectSummary(record: ChatRecord): ChatSummary | null {
	const { messages, turns: _turns, ...rest } = record;
	const { tree: _tree, ...summary } = rest as typeof rest & { tree?: unknown };
	try {
		return {
			...summary,
			kind: summary.kind ?? "chat",
			archived: !!summary.archivedAt,
			messageCount: messages.length,
			pendingProblem: false,
		};
	} catch (error) {
		console.error(`[chat ${summary.id}] summary projection failed:`, error);
		return null;
	}
}

function createChat(title: string, kind?: "practice" | "chat", options?: { ephemeral?: boolean }): ChatRecord {
	const now = new Date().toISOString();
	const record: ChatRecord = {
		id: `chat_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 8)}`,
		title: title.trim() || "Untitled session",
		createdAt: now,
		updatedAt: now,
		messages: [],
		kind: kind ?? "chat",
		...(options?.ephemeral ? { ephemeral: true } : {}),
	};
	fs.mkdirSync(PATHS.chats, { recursive: true });
	writeChat(record);
	if (!options?.ephemeral) emit("chats-changed", {});
	return { ...record, version: CURRENT_CHAT_VERSION };
}

function writeChat(record: ChatRecord): void {
	const file = chatFile(record.id);
	const stamped: ChatRecord = { ...record, version: CURRENT_CHAT_VERSION };
	const written = writeFileAtomic(file, JSON.stringify(stamped, null, "\t"));
	const nextStat = statFile(file);
	if (nextStat && nextStat.ino === written.ino) {
		summaryCache.set(file, { stat: nextStat, summary: projectSummary(stamped) });
	} else {
		summaryCache.delete(file);
	}
	listCache.delete(PATHS.chats);
}

function getChat(id: string): ChatRecord | null {
	let file: string;
	try {
		file = chatFile(id);
	} catch {
		return null;
	}
	const text = readTextIfPresent(file);
	if (text === null) return null;
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		preserveCorrupt(file);
		return null;
	}
	const version = (parsed as { version?: unknown }).version;
	if (typeof version === "number" && version > CURRENT_CHAT_VERSION) {
		console.error(
			`[chat ${id}] record stamped with schema version ${version} > ${CURRENT_CHAT_VERSION} — this app build is older; refusing to read it`,
		);
		return null;
	}
	return parsed as ChatRecord;
}

function summaryForFile(filePath: string, id: string): ChatSummary | null {
	const currentStat = statFile(filePath);
	if (!currentStat) {
		summaryCache.delete(filePath);
		return null;
	}
	const cached = summaryCache.get(filePath);
	if (cached && sameStat(cached.stat, currentStat)) return cached.summary;
	const record = getChat(id);
	const summary = record ? projectSummary(record) : null;
	summaryCache.set(filePath, { stat: currentStat, summary });
	return summary;
}

function listChats(): ChatSummary[] {
	const dir = PATHS.chats;
	try {
		const dirStat = statFile(dir);
		if (!dirStat) {
			fs.mkdirSync(dir, { recursive: true });
			listCache.delete(dir);
			return [];
		}
		const names = fs.readdirSync(dir).filter((name) => name.endsWith(".json"));
		const cachedList = listCache.get(dir);
		if (cachedList && cachedList.dirMtimeNs === dirStat.mtimeNs && cachedList.fileCount === names.length) {
			let allMatch = true;
			for (const name of names) {
				const filePath = path.join(dir, name);
				const currentStat = statFile(filePath);
				const cachedEntry = summaryCache.get(filePath);
				if (!currentStat || !cachedEntry || !sameStat(cachedEntry.stat, currentStat)) {
					allMatch = false;
					break;
				}
			}
			if (allMatch) return cachedList.summaries.map((summary) => ({ ...summary }));
		}
		const summaries: ChatSummary[] = [];
		for (const name of names) {
			const filePath = path.join(dir, name);
			const summary = summaryForFile(filePath, name.slice(0, -5));
			if (summary && !summary.ephemeral) summaries.push(summary);
		}
		summaries.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
		listCache.set(dir, { dirMtimeNs: dirStat.mtimeNs, fileCount: names.length, summaries });
		return summaries.map((summary) => ({ ...summary }));
	} catch {
		return [];
	}
}

function saveMessages(id: string, messages: LannaMessage[]): void {
	const record = getChat(id);
	if (!record) throw new Error(`Chat not found: ${id}`);
	record.messages = messages;
	record.updatedAt = new Date().toISOString();
	writeChat(record);
}

function appendTurnUsage(id: string, entry: TurnUsage): void {
	const record = getChat(id);
	if (!record) throw new Error(`Chat not found: ${id}`);
	record.turns = record.turns?.some((turn) => turn.id === entry.id) ? record.turns : [...(record.turns ?? []), entry];
	writeChat(record);
}

function saveSettings(id: string, settings: ChatSettings): void {
	const record = getChat(id);
	if (!record) throw new Error(`Chat not found: ${id}`);
	record.settings = settings;
	writeChat(record);
}

function setTutorUnit(id: string, unit: string): void {
	const record = getChat(id);
	if (!record) throw new Error(`Chat not found: ${id}`);
	record.tutorUnit = unit;
	writeChat(record);
}

function markTutorCounted(id: string): void {
	const record = getChat(id);
	if (!record) throw new Error(`Chat not found: ${id}`);
	record.tutorCounted = true;
	writeChat(record);
}

function renameChat(id: string, title: string): ChatRecord {
	const record = getChat(id);
	if (!record) throw new Error(`Chat not found: ${id}`);
	record.title = title.trim() || "Untitled session";
	writeChat(record);
	emit("chats-changed", {});
	return record;
}

function setArchived(id: string, archived: boolean): ChatRecord {
	const record = getChat(id);
	if (!record) throw new Error(`Chat not found: ${id}`);
	if (archived) record.archivedAt = record.archivedAt ?? new Date().toISOString();
	else delete record.archivedAt;
	writeChat(record);
	emit("chats-changed", {});
	return record;
}

function setEphemeral(id: string, ephemeral: boolean): ChatRecord {
	const record = getChat(id);
	if (!record) throw new Error(`Chat not found: ${id}`);
	if (ephemeral) record.ephemeral = true;
	else delete record.ephemeral;
	writeChat(record);
	emit("chats-changed", {});
	return record;
}

function deleteChat(id: string): boolean {
	const file = chatFile(id);
	if (!fs.existsSync(file)) return false;
	try {
		const trash = path.join(PATHS.chats, "trash");
		fs.mkdirSync(trash, { recursive: true });
		let target = path.join(trash, `${id}.json`);
		if (fs.existsSync(target)) target = path.join(trash, `${id}.${Date.now().toString(36)}.json`);
		fs.renameSync(file, target);
		summaryCache.delete(file);
		listCache.delete(PATHS.chats);
		emit("chats-changed", {});
		return true;
	} catch {
		return false;
	}
}

function trashDir(): string {
	return path.join(PATHS.chats, "trash");
}

function trashedFile(id: string): string | null {
	const dir = trashDir();
	if (!fs.existsSync(dir)) return null;
	const plain = path.join(dir, `${id}.json`);
	const copies = fs
		.readdirSync(dir)
		.filter((name) => name.startsWith(`${id}.`) && name.endsWith(".json"))
		.map((name) => path.join(dir, name))
		.sort((left, right) => fs.statSync(right).mtimeMs - fs.statSync(left).mtimeMs);
	return copies.includes(plain) ? plain : (copies[0] ?? null);
}

export function trashedChat(id: string): boolean {
	return trashedFile(id) !== null;
}

export function restoreChat(id: string): boolean {
	const from = trashedFile(id);
	const destination = chatFile(id);
	if (!from || fs.existsSync(destination)) return false;
	try {
		fs.renameSync(from, destination);
		summaryCache.delete(destination);
		listCache.delete(PATHS.chats);
		emit("chats-changed", {});
		return true;
	} catch {
		return false;
	}
}

export const chatStore: ChatStore = {
	createChat,
	getChat,
	listChats,
	saveMessages,
	saveSettings,
	setTutorUnit,
	markTutorCounted,
	renameChat,
	setArchived,
	setEphemeral,
	deleteChat,
	appendTurnUsage,
};
