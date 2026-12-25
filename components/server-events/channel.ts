import { SERVER_EVENT_TYPES, type ServerEventType, type ServerEvents } from "@/src/core";

type Listener<Type extends ServerEventType> = (payload: ServerEvents[Type]) => void;

function tell<Input>(listeners: ReadonlySet<(input: Input) => void> | undefined, input: Input) {
	for (const listener of [...(listeners ?? [])]) {
		try {
			listener(input);
		} catch (error) {
			console.error("[events] a listener failed:", error);
		}
	}
}

function join<Item>(group: Set<Item>, item: Item): () => void {
	group.add(item);
	return () => void group.delete(item);
}

export class ServerChannel {
	private readonly listeners: { [Type in ServerEventType]?: Set<Listener<Type>> } = {};
	private readonly openListeners = new Set<() => void>();

	on<Type extends ServerEventType>(type: Type, listener: Listener<Type>): () => void {
		const group: Set<Listener<Type>> = (this.listeners[type] ??= new Set() as never);
		return join(group, listener);
	}

	onOpen(listener: () => void): () => void {
		return join(this.openListeners, listener);
	}

	receive<Type extends ServerEventType>(type: Type, data: string): void {
		try {
			tell(this.listeners[type] as Set<Listener<Type>> | undefined, JSON.parse(data) as ServerEvents[Type]);
		} catch (error) {
			console.error(`[events] unreadable ${type} event:`, error);
		}
	}

	opened(): void {
		tell<void>(this.openListeners, undefined);
	}
}

// EventSource reconnects by itself after a dropped connection and fires "open" again each time.
export function openStream(channel: ServerChannel): () => void {
	const source = new EventSource("/api/events");
	source.addEventListener("open", () => channel.opened());
	for (const type of SERVER_EVENT_TYPES) {
		source.addEventListener(type, (event: MessageEvent<string>) => channel.receive(type, event.data));
	}
	return () => source.close();
}
