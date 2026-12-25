import { messagesFor, type ChatInput, type LannaMessage } from "../../src/core";
import { localId } from "./local-id";

export function optimisticEntries(input: ChatInput): LannaMessage[] {
	return messagesFor(input).map((message) => ({ ...message, id: localId() }));
}
