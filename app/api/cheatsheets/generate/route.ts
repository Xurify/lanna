import { apiRoute, publicErrorMessage, readJsonBody } from "@/src/server/api-route";
import { BODY_LIMITS } from "@/src/server/body-limit";
import { generateCheatsheetDraft } from "@/src/server/cheatsheet-generate";
import { CHEATSHEET_MAX_CHARS } from "@/src/core";

export const dynamic = "force-dynamic";

type Body = { prompt?: unknown; previous?: unknown; change?: unknown; fresh?: unknown } | null;

const str = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

export const POST = apiRoute({ maxBytes: BODY_LIMITS.cheatsheet }, async function POST(req: Request) {
	const body = (await readJsonBody(req)) as Body;
	const prompt = str(body?.prompt, 2000).trim();
	if (!prompt) return Response.json({ message: "Say what the cheatsheet is for." }, { status: 400 });
	try {
		const draft = await generateCheatsheetDraft({
			prompt,
			previous: str(body?.previous, CHEATSHEET_MAX_CHARS),
			change: str(body?.change, 2000),
			fresh: body?.fresh === true,
		});
		return Response.json({ draft });
	} catch (err) {
		return Response.json({ message: publicErrorMessage(err) }, { status: 400 });
	}
});
