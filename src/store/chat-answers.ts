import path from "node:path";
import { PATHS } from "../../config.ts";
import type { ChatAnswer } from "../core/chat-answers.ts";
import { appendJsonlCached, readJsonlCached } from "./file-cache.ts";

export function chatAnswersFile(): string {
	return path.join(PATHS.chats, "answers.jsonl");
}

export function appendChatAnswer(answer: ChatAnswer): void {
	appendJsonlCached(chatAnswersFile(), answer);
}

export function readChatAnswers(): ChatAnswer[] {
	return [...readJsonlCached<ChatAnswer>(chatAnswersFile()).entries];
}
