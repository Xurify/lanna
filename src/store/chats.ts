import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import type { LannaMessage } from "../core/chat-messages.ts";
import {
	CURRENT_CHAT_VERSION,
	type ChatKind,
	type ChatRecord,
	type ChatSettings,
	type ChatSummary,
	type TurnUsage,
} from "../core/contracts/chat.ts";
import { emit } from "../core/events.ts";
import { processWide } from "../core/process-wide.ts";
import { moveFile, preserveCorrupt, readTextIfPresent, writeFileAtomic } from "./atomic-file.ts";
import { sameStat, statFile, type FileStatSignature } from "./file-cache.ts";

const UNTITLED = "Untitled chat";

const known = processWide(
	"store.chats",
	() => new Map<string, { stat: FileStatSignature; summary: ChatSummary | null }>(),
);

const trashFolder = () => path.join(PATHS.chats, "trash");
const announce = () => emit("chats-changed", {});

function fileOf(id: string): string | null {
	return /^[\w-]+$/.test(id) ? path.join(PATHS.chats, `${id}.json`) : null;
}

function read(file: string): ChatRecord | null {
	const text = readTextIfPresent(file);
	if (text === null) return null;
	let chat: ChatRecord;
	try {
		chat = JSON.parse(text) as ChatRecord;
	} catch {
		preserveCorrupt(file);
		return null;
	}
	if ((chat.version ?? 0) <= CURRENT_CHAT_VERSION) return chat;
	console.error(`[chats] ${file} was written by a newer Lanna (version ${chat.version}), so this one leaves it alone.`);
	return null;
}

function write(chat: ChatRecord): void {
	const file = fileOf(chat.id);
	if (!file) throw new Error(`Invalid chat id: ${chat.id}`);
	const { ino } = writeFileAtomic(file, JSON.stringify({ ...chat, version: CURRENT_CHAT_VERSION }, null, "\t"));
	const stat = statFile(file);
	if (stat?.ino === ino) known.set(file, { stat, summary: summaryOf(chat) });
	else known.delete(file);
}

function summaryOf(chat: ChatRecord): ChatSummary {
	const { id, title, createdAt, updatedAt, settings, ephemeral } = chat;
	return {
		id,
		title,
		createdAt,
		updatedAt,
		kind: chat.kind ?? "chat",
		archived: chat.archivedAt !== undefined,
		messageCount: chat.messages.length,
		...(settings && { settings }),
		...(ephemeral && { ephemeral }),
	};
}

function summaryIn(file: string): ChatSummary | null {
	const stat = statFile(file);
	if (!stat) return null;
	const seen = known.get(file);
	if (seen && sameStat(seen.stat, stat)) return seen.summary;
	const chat = read(file);
	const summary = chat && summaryOf(chat);
	known.set(file, { stat, summary });
	return summary;
}

function edit(id: string, change: (chat: ChatRecord) => Partial<ChatRecord>): ChatRecord {
	const chat = chatStore.get(id);
	if (!chat) throw new Error(`Chat not found: ${id}`);
	const edited = { ...chat, ...change(chat) };
	write(edited);
	return edited;
}

interface NewChat {
	kind?: ChatKind;
	ephemeral?: boolean;
	tutorUnit?: string;
	settings?: ChatSettings;
}

export type ChatStore = typeof chatStore;

export const chatStore = {
	create(title: string, { kind = "chat", ephemeral, tutorUnit, settings }: NewChat = {}): ChatRecord {
		const at = new Date();
		const chat: ChatRecord = {
			id: `chat_${at.getTime().toString(36)}_${crypto.randomUUID().slice(0, 8)}`,
			title: title.trim() || UNTITLED,
			createdAt: at.toISOString(),
			updatedAt: at.toISOString(),
			messages: [],
			kind,
			...(ephemeral && { ephemeral }),
			...(tutorUnit && { tutorUnit }),
			...(settings && { settings }),
		};
		fs.mkdirSync(PATHS.chats, { recursive: true });
		write(chat);
		if (!ephemeral) announce();
		return chat;
	},

	get(id: string): ChatRecord | null {
		const file = fileOf(id);
		return file ? read(file) : null;
	},

	list(): ChatSummary[] {
		if (!fs.existsSync(PATHS.chats)) return [];
		return fs
			.readdirSync(PATHS.chats)
			.filter((name) => name.endsWith(".json"))
			.flatMap((name) => summaryIn(path.join(PATHS.chats, name)) ?? [])
			.filter((summary) => !summary.ephemeral)
			.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
			.map((summary) => ({ ...summary }));
	},

	saveMessages(id: string, messages: LannaMessage[]): void {
		edit(id, () => ({ messages, updatedAt: new Date().toISOString() }));
	},

	addTurn(id: string, turn: TurnUsage): void {
		edit(id, ({ turns = [] }) => ({ turns: turns.some((saved) => saved.id === turn.id) ? turns : [...turns, turn] }));
	},

	markTutorCounted(id: string): void {
		edit(id, () => ({ tutorCounted: true }));
	},

	rename(id: string, title: string): ChatRecord {
		const renamed = edit(id, () => ({ title: title.trim() || UNTITLED }));
		announce();
		return renamed;
	},

	archive(id: string, archived: boolean): ChatRecord {
		const changed = edit(id, ({ archivedAt = new Date().toISOString() }) => ({
			archivedAt: archived ? archivedAt : undefined,
		}));
		announce();
		return changed;
	},

	keep(id: string, kept: boolean): ChatRecord {
		const changed = edit(id, () => ({ ephemeral: kept ? undefined : true }));
		announce();
		return changed;
	},

	trash(id: string): boolean {
		const file = fileOf(id);
		if (!file || !fs.existsSync(file)) return false;
		const plain = path.join(trashFolder(), `${id}.json`);
		const taken = fs.existsSync(plain);
		fs.mkdirSync(trashFolder(), { recursive: true });
		moveFile(file, taken ? path.join(trashFolder(), `${id}.${Date.now().toString(36)}.json`) : plain);
		announce();
		return true;
	},

	inTrash(id: string): boolean {
		return newestInTrash(id) !== null;
	},

	restore(id: string): boolean {
		const [from, to] = [newestInTrash(id), fileOf(id)];
		if (!from || !to || fs.existsSync(to)) return false;
		moveFile(from, to);
		announce();
		return true;
	},
};

function newestInTrash(id: string): string | null {
	if (!fs.existsSync(trashFolder())) return null;
	const copies = fs
		.readdirSync(trashFolder())
		.filter((name) => name.startsWith(`${id}.`) && name.endsWith(".json"))
		.map((name) => path.join(trashFolder(), name))
		.sort((left, right) => fs.statSync(right).mtimeMs - fs.statSync(left).mtimeMs);
	return copies[0] ?? null;
}
