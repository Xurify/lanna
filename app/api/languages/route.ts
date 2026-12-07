import { apiRoute, readJsonBody, publicErrorMessage } from "@/src/server/api-route";
import {
	addEstimates,
	languageCatalog,
	removeLanguage,
	restoreLanguage,
	startLanguageAdd,
} from "@/src/server/language-add";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET() {
	return Response.json({ languages: languageCatalog(), writers: addEstimates() });
});

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as { action?: unknown; id?: unknown; slot?: unknown } | null;
	if ((body?.action !== "add" && body?.action !== "remove") || typeof body.id !== "string") {
		return Response.json({ message: 'body must be {action: "add" | "remove", id}' }, { status: 400 });
	}
	try {
		if (body.action === "remove") {
			removeLanguage(body.id);
			return Response.json({ ok: true });
		}
		if (restoreLanguage(body.id)) return Response.json({ ok: true, restored: true });
		const slot = body.slot === "cheap" || body.slot === "dictionary" ? body.slot : "strong";
		const { taskId } = startLanguageAdd(body.id, { slot });
		return Response.json({ ok: true, taskId });
	} catch (err) {
		return Response.json({ message: publicErrorMessage(err) }, { status: 409 });
	}
});
