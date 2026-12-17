import { apiRoute, IMMUTABLE, NO_STORE, publicErrorMessage } from "@/src/server/api-route";
import { readTtsClipBytes, synthesize, TTS_MAX_CHARS, ttsTiers, ttsVoice, type TtsTier } from "@/src/server/tts";

export const dynamic = "force-dynamic";

const TIERS = new Set<TtsTier>(["elevenlabs", "edge", "piper"]);

function matchesIfNoneMatch(headerValue: string | null, etag: string): boolean {
	if (!headerValue) return false;
	const trimmed = headerValue.trim();
	if (trimmed === "*") return true;
	const bare = etag.replace(/^W\//, "");
	for (const candidate of trimmed.split(",")) {
		const normalized = candidate.trim().replace(/^W\//, "");
		if (normalized === bare) return true;
	}
	return false;
}

export const GET = apiRoute(async function GET(request: Request) {
	const url = new URL(request.url);
	if (url.searchParams.get("status") !== null) return Response.json({ tiers: ttsTiers() });
	const text = (url.searchParams.get("text") ?? "").trim();
	const lang = url.searchParams.get("lang") ?? "sk";
	const voice = ttsVoice(url.searchParams.get("voice"));
	const gender = url.searchParams.get("gender") === "male" ? "male" : "female";
	const style = url.searchParams.get("style") === "dialogue" ? "dialogue" : "narration";
	const skip = (url.searchParams.get("skip") ?? "")
		.split(",")
		.filter((tier): tier is TtsTier => TIERS.has(tier as TtsTier));
	const prefer = url.searchParams.get("prefer") === "elevenlabs" ? ("elevenlabs" as const) : undefined;
	const quick = url.searchParams.get("quick") === "1";
	if (!text) return Response.json({ message: "text is required" }, { status: 400 });
	if (text.length > TTS_MAX_CHARS) {
		return Response.json({ message: `text is longer than ${TTS_MAX_CHARS} characters` }, { status: 413 });
	}
	try {
		const clip = await synthesize({
			text,
			lang,
			voice,
			gender,
			style,
			skip,
			...(prefer ? { prefer } : {}),
			...(quick ? { quick } : {}),
		});
		if (!clip) {
			return new Response(null, {
				status: 204,
				headers: { "cache-control": NO_STORE, "x-tts-fallback": "browser" },
			});
		}
		const etag = clip.etag ? `"${clip.etag}"` : undefined;
		if (etag && matchesIfNoneMatch(request.headers.get("if-none-match"), etag)) {
			return new Response(null, {
				status: 304,
				headers: {
					"cache-control": IMMUTABLE,
					etag,
					"x-tts-tier": clip.tier,
				},
			});
		}
		const data = await readTtsClipBytes(clip);
		return new Response(new Uint8Array(data), {
			headers: {
				"content-type": clip.contentType,
				"content-length": String(data.length),
				"cache-control": IMMUTABLE,
				...(etag ? { etag } : {}),
				"x-tts-tier": clip.tier,
			},
		});
	} catch (error) {
		return Response.json({ message: publicErrorMessage(error) }, { status: 400 });
	}
});
