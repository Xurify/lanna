/**
 * GET /api/activity — the dock's one poll: every running background
 * process, every view (chat, home, everywhere). Composition only — the
 * feed lives in server/observability.ts; costs are projected server-side
 * through Pi's catalog and public calculator. See that module's header for why /api/jobs stays
 * chat-scoped and untouched.
 */
import { apiRoute } from "@/src/server/api-route";
import { activityFeed } from "@/src/server/observability";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET() {
	return Response.json(activityFeed());
});
