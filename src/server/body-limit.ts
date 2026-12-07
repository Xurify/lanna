/** The most a request body may hold, by what the route takes. */
export const BODY_LIMITS = {
	json: 256 * 1024,
	prompt: 512 * 1024,
	cheatsheet: 1024 * 1024,
	import: 4 * 1024 * 1024,
	recording: 12 * 1024 * 1024 + 256 * 1024,
} as const;

export function tooLargeResponse(maxBytes: number): Response {
	return Response.json(
		{
			error: "request too large",
			message: `This request is larger than the ${Math.round(maxBytes / 1024)} KB this route takes.`,
		},
		{ status: 413, headers: { "Cache-Control": "no-store" } },
	);
}

/**
 * A 413 when the request announces a body over `maxBytes`, else null. This
 * reads only the Content-Length header, so a chunked body that announces no
 * length passes it: `readBoundedBody` is the check that counts the bytes.
 */
export function bodyTooLarge(request: Request, maxBytes: number): Response | null {
	const announced = request.headers.get("content-length");
	if (announced === null) return null;
	const length = Number(announced);
	if (Number.isFinite(length) && length >= 0 && length <= maxBytes) return null;
	return tooLargeResponse(maxBytes);
}

/**
 * The request body, read chunk by chunk and abandoned as soon as it passes
 * `maxBytes`: "too-large" then, whatever Content-Length said or left out.
 */
export async function readBoundedBody(request: Request, maxBytes: number): Promise<Uint8Array | "too-large"> {
	if (bodyTooLarge(request, maxBytes)) return "too-large";
	if (!request.body) return new Uint8Array(0);
	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.byteLength;
		if (total > maxBytes) {
			await reader.cancel().catch(() => {});
			return "too-large";
		}
		chunks.push(value);
	}
	if (chunks.length === 1) return chunks[0]!;
	const bytes = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return bytes;
}
