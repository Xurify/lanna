import { apiRoute, readJsonBody, tzOffset } from "@/src/server/api-route";
import { recordSound } from "@/src/server/lesson";

export const dynamic = "force-dynamic";

const MAX_MS = 3_600_000;

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as {
		id?: unknown;
		clear?: unknown;
		scored?: unknown;
		ms?: unknown;
		tz?: unknown;
	} | null;
	const count = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 50 ? v : null);
	const clear = count(body?.clear);
	const scored = count(body?.scored);
	if (!body || typeof body.id !== "string" || clear === null || scored === null || clear > scored)
		return Response.json({ message: "id, clear and scored are required, clear at most scored" }, { status: 400 });
	const ms = typeof body.ms === "number" && Number.isFinite(body.ms) && body.ms > 0 ? Math.min(body.ms, MAX_MS) : 0;
	const tz = tzOffset(body.tz);
	if (!recordSound(body.id, clear, scored, ms, tz))
		return Response.json({ message: "unknown sound unit" }, { status: 404 });
	return Response.json({ recorded: true });
});
