import { apiRoute, readJsonBody, publicErrorMessage } from "@/src/server/api-route";
import { answerPlacement } from "@/src/server/placement";

export const dynamic = "force-dynamic";

const VERDICTS = new Set(["exact", "accents", "wrong"]);

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as {
		id?: unknown;
		itemId?: unknown;
		given?: unknown;
		verdict?: unknown;
		ms?: unknown;
	} | null;
	if (!body || typeof body.id !== "string" || typeof body.itemId !== "string" || !VERDICTS.has(body.verdict as string))
		return Response.json({ message: "id, itemId and verdict are required" }, { status: 400 });
	try {
		return Response.json(
			await answerPlacement({
				id: body.id,
				itemId: body.itemId,
				given: typeof body.given === "string" ? body.given.slice(0, 200) : "",
				verdict: body.verdict as "exact" | "accents" | "wrong",
				ms: typeof body.ms === "number" ? body.ms : undefined,
			}),
		);
	} catch (err) {
		return Response.json({ message: publicErrorMessage(err) }, { status: 400 });
	}
});
