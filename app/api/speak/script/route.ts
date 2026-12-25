import { scriptFor } from "@/src/core";
import { activeLanguage } from "@/src/server/active-language";
import { apiRoute, readJsonBody } from "@/src/server/api-route";
import { recordScript } from "@/src/server/chapter-arc";

export const dynamic = "force-dynamic";

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as { scene?: unknown } | null;
	if (typeof body?.scene !== "string" || !scriptFor(body.scene, activeLanguage().id))
		return Response.json({ message: "A scene with a script is required." }, { status: 400 });
	recordScript(body.scene);
	return Response.json({ ok: true });
});
