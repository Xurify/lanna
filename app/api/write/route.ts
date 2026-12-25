import { apiRoute, readJsonBody } from "@/src/server/api-route";
import { checkWritten } from "@/src/server/written-text";

export const dynamic = "force-dynamic";

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as { text?: unknown } | null;
	if (!body || typeof body.text !== "string")
		return Response.json({ message: "Write something first." }, { status: 400 });
	try {
		return Response.json(checkWritten(body.text));
	} catch (error) {
		return Response.json({ message: (error as Error).message }, { status: 400 });
	}
});
