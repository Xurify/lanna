import { Type } from "typebox";
import { ApiError, apiRoute, readJson } from "@/src/server/api-route";
import { abortTask } from "@/src/server/tasks";
import { abortTurn } from "@/src/server/turn/registry";

const Running = Type.Object({
	kind: Type.Union([Type.Literal("turn"), Type.Literal("task")]),
	id: Type.String({ pattern: "^[\\w:-]+$" }),
});

export const POST = apiRoute(async (request: Request) => {
	const { kind, id } = await readJson(request, Running, "Name a running turn or task.");
	const stopped = kind === "turn" ? abortTurn(id) : abortTask(id);
	if (!stopped) throw new ApiError(409, `This ${kind} is not running.`);
	return Response.json({ ok: true });
});
