import { ApiError, apiRoute } from "@/src/server/api-route";
import { chatStore } from "@/src/server/chats";

export const POST = apiRoute(async (_request: Request, { params }: { params: Promise<{ id: string }> }) => {
	const { id } = await params;
	if (!chatStore.get(id) && !chatStore.restore(id)) throw new ApiError(404, "This chat is not in the trash.");
	return Response.json({ ok: true });
});
