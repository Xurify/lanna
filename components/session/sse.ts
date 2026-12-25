import type { WireEvent } from "./wire";

export type TurnFrame = WireEvent | { type: "turn-settled" } | { type: "end" };

const DATA_PREFIX = "data: ";
const END_OF_TURN = "[DONE]";

// Frames are separated by a blank line (WHATWG Server-Sent Events).
const FRAME_BREAK = "\n\n";

export async function* turnFrames(response: Response): AsyncGenerator<TurnFrame, void> {
	let unread = "";
	for await (const text of textOf(response)) {
		const frames = (unread + text).split(FRAME_BREAK);
		unread = frames.pop() ?? "";
		for (const frame of frames) {
			const payload = payloadOf(frame);
			if (payload === undefined) continue;
			yield payload === END_OF_TURN ? { type: "end" } : (JSON.parse(payload) as TurnFrame);
		}
	}
}

async function* textOf(response: Response): AsyncGenerator<string, void> {
	const reader = response.body?.getReader();
	if (!reader) return;
	const decoder = new TextDecoder();
	try {
		for (;;) {
			const chunk = await reader.read().catch(() => null);
			if (chunk === null || chunk.done) return;
			yield decoder.decode(chunk.value, { stream: true });
		}
	} finally {
		await reader.cancel().catch(() => {});
	}
}

function payloadOf(frame: string): string | undefined {
	const line = frame.split("\n").find((candidate) => candidate.startsWith(DATA_PREFIX));
	return line?.slice(DATA_PREFIX.length);
}
