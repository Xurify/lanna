import { apiRoute, readJsonBody } from "@/src/server/api-route";
import { tryWrittenFix } from "@/src/server/written-text";

export const dynamic = "force-dynamic";

const MAX_FIX = 200;

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as { text?: unknown; slip?: unknown; fix?: unknown } | null;
	if (
		!body ||
		typeof body.text !== "string" ||
		typeof body.slip !== "string" ||
		typeof body.fix !== "string" ||
		body.fix.length > MAX_FIX
	)
		return Response.json({ message: "The text, the spot and your change are required." }, { status: 400 });
	try {
		return Response.json(tryWrittenFix(body.text, body.slip, body.fix));
	} catch (error) {
		return Response.json({ message: (error as Error).message }, { status: 409 });
	}
});
