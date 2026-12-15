import { apiRoute } from "@/src/server/api-route";
import {
	ALERT_SOUND_MAX_BYTES,
	AlertSoundError,
	alertSoundResponse,
	deleteAlertSound,
	readAlertSound,
	readAlertSoundBytes,
	saveAlertSound,
} from "@/src/server/alert-sound";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET(req: Request) {
	if (new URL(req.url).searchParams.has("info")) return Response.json({ sound: await readAlertSound() });
	const stored = await readAlertSoundBytes();
	if (!stored) return new Response("Not found", { status: 404 });
	return alertSoundResponse(new Uint8Array(stored.bytes), stored.sound.mimeType, req.headers.get("range"));
});

export const POST = apiRoute({ maxBytes: ALERT_SOUND_MAX_BYTES + 64 * 1024 }, async function POST(req: Request) {
	let file: File;
	try {
		const entry = (await req.formData()).get("file");
		if (!(entry instanceof File)) return Response.json({ message: "file is required" }, { status: 400 });
		file = entry;
	} catch {
		return Response.json({ message: "bad request" }, { status: 400 });
	}
	try {
		return Response.json({ sound: await saveAlertSound(new Uint8Array(await file.arrayBuffer()), file.name) });
	} catch (err) {
		if (err instanceof AlertSoundError) return Response.json({ message: err.message }, { status: 400 });
		throw err;
	}
});

export const DELETE = apiRoute(async function DELETE() {
	await deleteAlertSound();
	return Response.json({ deleted: true });
});
