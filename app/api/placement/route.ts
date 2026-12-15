import { apiRoute, readJsonBody, publicErrorMessage, tzOffset } from "@/src/server/api-route";
import { finishPlacement, startPlacement } from "@/src/server/placement";

export const dynamic = "force-dynamic";

const fail = (err: unknown, status = 400) => Response.json({ message: publicErrorMessage(err) }, { status });

export const GET = apiRoute(async function GET(req: Request) {
	const url = new URL(req.url);
	try {
		return Response.json(startPlacement({ recheck: url.searchParams.get("recheck") === "1" }));
	} catch (err) {
		return fail(err, 500);
	}
});

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as {
		id?: unknown;
		ms?: unknown;
		activeMs?: unknown;
		tz?: unknown;
	} | null;
	if (!body || typeof body.id !== "string") return Response.json({ message: "id is required" }, { status: 400 });
	const tz = tzOffset(body.tz);
	try {
		return Response.json(
			finishPlacement({
				id: body.id,
				ms: typeof body.ms === "number" ? body.ms : undefined,
				activeMs: typeof body.activeMs === "number" ? body.activeMs : undefined,
				tz,
			}),
		);
	} catch (err) {
		return fail(err);
	}
});
