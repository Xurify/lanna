// Next dev compiles each route as its own module entry, so a module-level singleton is not shared between routes.
// globalThis is shared by every module instance in one process.

export interface ServerEvents {
	"turn-started": { chatId: string };
	"turn-settled": { chatId: string };
	"activity-changed": Record<string, never>;
	"chats-changed": Record<string, never>;
	"subscriptions-changed": Record<string, never>;
	"record-changed": { chatId: string };
	"compaction-changed": { chatId: string; running: boolean };
	"reading-changed": { storyId?: string; sourceId?: string };
	"story-audio-changed": Record<string, never>;
	"backup-changed": Record<string, never>;
	"access-changed": Record<string, never>;
	"reminders-changed": Record<string, never>;
}

export type ServerEventType = keyof ServerEvents;

export const SERVER_EVENT_TYPES = [
	"turn-started",
	"turn-settled",
	"activity-changed",
	"chats-changed",
	"subscriptions-changed",
	"record-changed",
	"compaction-changed",
	"reading-changed",
	"story-audio-changed",
	"backup-changed",
	"access-changed",
	"reminders-changed",
] as const satisfies readonly ServerEventType[];

export type ServerEvent<K extends ServerEventType = ServerEventType> = K extends ServerEventType
	? { type: K } & ServerEvents[K]
	: never;

type ServerEventListener = (event: ServerEvent) => void;

interface LannaEventsGlobal {
	__lhEventBus?: Set<ServerEventListener>;
}

function listeners(): Set<ServerEventListener> {
	const g = globalThis as typeof globalThis & LannaEventsGlobal;
	return (g.__lhEventBus ??= new Set());
}

export function subscribe(listener: ServerEventListener): () => void {
	const set = listeners();
	set.add(listener);
	return () => set.delete(listener);
}

export function emit<K extends ServerEventType>(type: K, payload: ServerEvents[K]): void {
	// A Set being iterated visits members added during the loop, so the loop walks a copy.
	for (const listener of [...listeners()]) {
		try {
			listener({ type, ...payload } as ServerEvent);
		} catch (err) {
			console.error(`[events] listener failed on ${type}:`, err);
		}
	}
}
