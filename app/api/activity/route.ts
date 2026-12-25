import { apiRoute } from "@/src/server/api-route";
import { listTasks } from "@/src/server/tasks";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET() {
	return Response.json({ tasks: listTasks() });
});
