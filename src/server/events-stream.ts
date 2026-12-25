import { subscribe } from "../core/events.ts";

const KEEP_ALIVE_MS = 25_000;

const HEADERS = {
	"Content-Type": "text/event-stream",
	"Cache-Control": "no-cache, no-transform",
	// nginx holds a response back until it is complete unless this header says otherwise.
	"X-Accel-Buffering": "no",
};

export function eventsResponse(): Response {
	const encoder = new TextEncoder();
	let close = () => {};
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			const send = (text: string) => {
				try {
					controller.enqueue(encoder.encode(`${text}\n\n`));
				} catch {
					close();
				}
			};
			const unsubscribe = subscribe(({ type, ...payload }) => send(`event: ${type}\ndata: ${JSON.stringify(payload)}`));
			const keepAlive = setInterval(send, KEEP_ALIVE_MS, ": still here");
			close = () => {
				unsubscribe();
				clearInterval(keepAlive);
			};
			// Chromium opens an EventSource only after the first bytes of the body arrive.
			send(": connected");
		},
		cancel: () => close(),
	});
	return new Response(body, { headers: HEADERS });
}
