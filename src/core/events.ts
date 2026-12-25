import { processWide } from "./process-wide.ts";

type Nothing = Record<string, never>;

export interface ServerEvents {
	"turn-started": { chatId: string };
	"turn-settled": { chatId: string };
	"record-changed": { chatId: string };
	"compaction-changed": { chatId: string; running: boolean };
	"chats-changed": Nothing;
	"activity-changed": Nothing;
	"reading-changed": { storyId?: string; sourceId?: string };
	"story-audio-changed": Nothing;
	"subscriptions-changed": Nothing;
	"backup-changed": Nothing;
	"access-changed": Nothing;
	"reminders-changed": Nothing;
}

export type ServerEventType = keyof ServerEvents;
export type ServerEvent = { [Type in ServerEventType]: { type: Type } & ServerEvents[Type] }[ServerEventType];

const TYPES: Readonly<Record<ServerEventType, true>> = {
	"turn-started": true,
	"turn-settled": true,
	"record-changed": true,
	"compaction-changed": true,
	"chats-changed": true,
	"activity-changed": true,
	"reading-changed": true,
	"story-audio-changed": true,
	"subscriptions-changed": true,
	"backup-changed": true,
	"access-changed": true,
	"reminders-changed": true,
};

export const SERVER_EVENT_TYPES = Object.keys(TYPES) as ServerEventType[];

type Listener = (event: ServerEvent) => void;

const listeners = processWide("server-events", () => new Set<Listener>());

export function subscribe(listener: Listener): () => void {
	listeners.add(listener);
	return () => void listeners.delete(listener);
}

export function emit<Type extends ServerEventType>(type: Type, payload: ServerEvents[Type]): void {
	for (const listener of Array.from(listeners)) {
		try {
			listener({ type, ...payload } as ServerEvent);
		} catch (error) {
			console.error(`[events] a listener failed on ${type}:`, error);
		}
	}
}
