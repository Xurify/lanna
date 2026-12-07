/**
 * POST /api/activity/abort — stop a running process. Body {kind: "turn"|"task", id}:
 * the chatId for a turn (any client may stop it; a view leaving never does),
 * the task id for a background task. not running → 409, stopped → 200.
 */
import { Type } from "typebox";
import { apiRoute, readJson } from "@/src/server/api-route";
import { abortTask } from "@/src/server/tasks";
import { abortTurn } from "@/src/server/turn/registry";

const AbortBody = Type.Object({
	kind: Type.Union([Type.Literal("turn"), Type.Literal("task")]),
	id: Type.String({ minLength: 1 }),
});

export const POST = apiRoute(async function POST(req: Request) {
	const { kind, id } = await readJson(req, AbortBody, 'Body must be {kind: "turn"|"task", id: string}');
	if (!/^[A-Za-z0-9:_-]+$/.test(id)) {
		return Response.json({ error: "Invalid id" }, { status: 400 });
	}

	if (kind === "task") {
		return abortTask(id)
			? Response.json({ ok: true })
			: Response.json({ ok: false, reason: "not_running" }, { status: 409 });
	}
	const outcome = abortTurn(id);
	if (!outcome.ok) return Response.json({ ok: false, reason: outcome.reason }, { status: 409 });
	return Response.json({ ok: true });
});
