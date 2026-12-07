import { apiRoute } from "@/src/server/api-route";
import { isTurnRunning } from "@/src/server/turn/liveness";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	if (!/^[A-Za-z0-9_-]+$/.test(id)) return Response.json({ error: "Invalid chatId" }, { status: 400 });
	return Response.json({ turnInFlight: isTurnRunning(id) });
});
