import { apiRoute } from "@/src/server/api-route";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { PATHS } from "@/config";
import { isDownloadedMediaId, isTikTokId } from "@/src/core";

function streamFileResponse(
	filePath: string,
	options: {
		status: number;
		headers: Record<string, string>;
		start?: number;
		end?: number;
		signal: AbortSignal;
	},
): Response {
	const fileStream = fs.createReadStream(filePath, {
		...(options.start !== undefined ? { start: options.start } : {}),
		...(options.end !== undefined ? { end: options.end } : {}),
	});
	const destroyOnAbort = () => fileStream.destroy();
	if (options.signal.aborted) fileStream.destroy();
	else options.signal.addEventListener("abort", destroyOnAbort, { once: true });
	fileStream.once("close", () => options.signal.removeEventListener("abort", destroyOnAbort));
	const webStream = Readable.toWeb(fileStream) as ReadableStream<Uint8Array>;
	return new Response(webStream, {
		status: options.status,
		headers: options.headers,
	});
}

export const GET = apiRoute(async function GET(request: Request) {
	const url = new URL(request.url);
	const id = url.searchParams.get("id")?.trim() ?? "";
	if (!isDownloadedMediaId(id)) {
		return NextResponse.json({ message: "Not a Spotify track or TikTok video id" }, { status: 400 });
	}
	const isCover = url.searchParams.get("cover") === "1";
	const audioDir = path.join(PATHS.media, "audio");
	if (isCover) {
		const coverPath = path.join(audioDir, `${id}.jpg`);
		let buffer: Buffer;
		try {
			buffer = await fs.promises.readFile(coverPath);
		} catch {
			return new Response(null, { status: 404 });
		}
		return new Response(new Uint8Array(buffer), {
			status: 200,
			headers: {
				"content-type": "image/jpeg",
				"content-length": String(buffer.byteLength),
				"cache-control": "private, max-age=86400",
			},
		});
	}

	const tiktok = isTikTokId(id);
	const mediaPath = path.join(audioDir, tiktok ? `${id}.mp4` : `${id}.mp3`);
	const contentType = tiktok ? "video/mp4" : "audio/mpeg";
	let stat: fs.Stats;
	try {
		stat = await fs.promises.stat(mediaPath);
	} catch {
		return NextResponse.json({ message: "Audio file not found" }, { status: 404 });
	}
	const total = stat.size;
	const range = request.headers.get("range");
	if (range) {
		// RFC 9110 §14.1.2 bytes=start-end range header for HTML5 <audio>/<video> seeking.
		const match = /^bytes=(\d*)-(\d*)$/i.exec(range.trim());
		if (match) {
			const start = match[1] ? Number.parseInt(match[1], 10) : 0;
			const end = match[2] ? Math.min(total - 1, Number.parseInt(match[2], 10)) : total - 1;
			if (start >= 0 && start < total && start <= end) {
				const length = end - start + 1;
				return streamFileResponse(mediaPath, {
					status: 206,
					start,
					end,
					signal: request.signal,
					headers: {
						"content-type": contentType,
						"content-length": String(length),
						"content-range": `bytes ${start}-${end}/${total}`,
						"accept-ranges": "bytes",
						"cache-control": "private, max-age=86400",
					},
				});
			}
		}
	}

	return streamFileResponse(mediaPath, {
		status: 200,
		signal: request.signal,
		headers: {
			"content-type": contentType,
			"content-length": String(total),
			"accept-ranges": "bytes",
			"cache-control": "private, max-age=86400",
		},
	});
});
