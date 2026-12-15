import { apiRoute, readJsonBody, publicErrorMessage } from "@/src/server/api-route";
import { analyzeNow, mistakesReport, writeGuide, writeListenGuide } from "@/src/server/mistakes";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET() {
	return Response.json(mistakesReport());
});

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as { action?: unknown; force?: unknown } | null;
	try {
		if (body?.action === "analyze") return Response.json(analyzeNow());
		if (body?.action === "guide") return Response.json(await writeGuide({ force: body.force === true }));
		if (body?.action === "listen-guide") return Response.json(await writeListenGuide({ force: body.force === true }));
	} catch (err) {
		return Response.json({ message: publicErrorMessage(err) }, { status: 422 });
	}
	return Response.json({ message: 'action must be "analyze", "guide" or "listen-guide"' }, { status: 400 });
});
