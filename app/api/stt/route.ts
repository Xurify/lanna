import { apiRoute, publicErrorMessage } from "@/src/server/api-route";
import { BODY_LIMITS } from "@/src/server/body-limit";
import { STT_MAX_BYTES, sttEngine, transcribe } from "@/src/server/speak";
import { availableSttEngines, type SttEngine } from "@/src/server/stt-engine";

export const dynamic = "force-dynamic";

const ALLOWED_ENGINES = new Set<SttEngine | "auto">(["auto", "elevenlabs", "deepgram", "groq"]);

function parseEngine(value: unknown): SttEngine | "auto" | undefined {
	if (typeof value !== "string") return undefined;
	return ALLOWED_ENGINES.has(value as SttEngine | "auto") ? (value as SttEngine | "auto") : undefined;
}

export const GET = apiRoute(async function GET() {
	return Response.json({ engine: sttEngine(), engines: availableSttEngines() });
});

export const POST = apiRoute({ maxBytes: BODY_LIMITS.recording }, async function POST(req: Request) {
	const type = req.headers.get("content-type") ?? "";
	const url = new URL(req.url);
	let data: Uint8Array;
	let lang: string | undefined;
	let engine: SttEngine | "auto" | undefined = parseEngine(url.searchParams.get("engine"));
	let feature: "speech" | "dictation" = url.searchParams.get("feature") === "dictation" ? "dictation" : "speech";
	try {
		if (type.startsWith("multipart/form-data")) {
			const form = await req.formData();
			const file = form.get("audio");
			if (!(file instanceof Blob)) return Response.json({ message: "audio is required" }, { status: 400 });
			const asked = form.get("lang");
			if (typeof asked === "string" && (asked === "auto" || asked === "multi" || /^[a-z]{2,3}$/.test(asked)))
				lang = asked;
			engine = parseEngine(form.get("engine")) ?? engine;
			if (form.get("feature") === "dictation") feature = "dictation";
			data = new Uint8Array(await file.arrayBuffer());
		} else data = new Uint8Array(await req.arrayBuffer());
	} catch {
		return Response.json({ message: "bad request" }, { status: 400 });
	}
	if (data.byteLength === 0) return Response.json({ message: "audio is required" }, { status: 400 });
	if (data.byteLength > STT_MAX_BYTES) return Response.json({ message: "the recording is too long" }, { status: 413 });
	try {
		return Response.json(await transcribe(data, lang, feature, engine));
	} catch (err) {
		const message = publicErrorMessage(err);
		return Response.json({ message }, { status: /No (speech-to-text|API) key/.test(message) ? 503 : 502 });
	}
});
