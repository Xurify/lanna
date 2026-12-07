// pi's steering queue drains at the next response boundary inside the same run (agent.steer, steeringMode "all").
import { apiRoute, readJsonBody } from "@/src/server/api-route";
import { getChat } from "@/src/server/chats";
import { steerLiveChat } from "@/src/server/steers";
import { ChatInputError, newUserSteer, parseUserSteerInput } from "@/src/core";

export const POST = apiRoute(async function POST(
	request: Request,
	ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
	const { id } = await ctx.params;
	if (!getChat(id)) return Response.json({ error: "unknown chat" }, { status: 404 });
	let input;
	try {
		const body = (await readJsonBody(request)) as { input?: unknown } | null;
		input = parseUserSteerInput(body?.input);
	} catch (err) {
		if (err instanceof ChatInputError) return Response.json({ error: err.message }, { status: 400 });
		throw err;
	}
	const message = newUserSteer(input.id, input.text);
	if (!steerLiveChat(id, message)) {
		return Response.json({ error: "no live turn to steer" }, { status: 409 });
	}
	return Response.json({ ok: true });
});
