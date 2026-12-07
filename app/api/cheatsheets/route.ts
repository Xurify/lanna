/**
 * GET /api/cheatsheets: the running language's cheatsheets, newest first
 * POST /api/cheatsheets {title, text}: a new one; 422 when the text has no phrase
 */
import { apiRoute, readJsonBody } from "@/src/server/api-route";
import { activeLanguage } from "@/src/server/active-language";
import { BODY_LIMITS } from "@/src/server/body-limit";
import { cheatsheetStore } from "@/src/server/route-stores";
import { CheatsheetParseError, CHEATSHEET_MAX_CHARS } from "@/src/core";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET(req: Request) {
	const q = new URL(req.url).searchParams.get("q")?.trim();
	return Response.json({ sheets: q ? cheatsheetStore.search(q, activeLanguage().tag) : cheatsheetStore.list() });
});

export const POST = apiRoute({ maxBytes: BODY_LIMITS.cheatsheet }, async function POST(req: Request) {
	const body = (await readJsonBody(req)) as { title?: unknown; text?: unknown } | null;
	if (typeof body?.text !== "string" || !body.text.trim())
		return Response.json({ message: "Add at least one phrase." }, { status: 400 });
	if (body.text.length > CHEATSHEET_MAX_CHARS)
		return Response.json({ message: "The text is too long for one cheatsheet." }, { status: 413 });
	try {
		return Response.json({
			sheet: cheatsheetStore.create(typeof body.title === "string" ? body.title : "", body.text),
		});
	} catch (err) {
		if (err instanceof CheatsheetParseError) return Response.json({ message: err.message }, { status: 422 });
		throw err;
	}
});
