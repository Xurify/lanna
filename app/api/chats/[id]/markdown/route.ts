import { exportChatMarkdown, slugifyTitle } from "@/src/core";
import { apiRoute } from "@/src/server/api-route";
import { getChat } from "@/src/server/chats";

export const GET = apiRoute(async (_request: Request, context: { params: Promise<{ id: string }> }) => {
	const chat = getChat((await context.params).id);
	if (!chat) return Response.json({ error: "Unknown chat" }, { status: 404 });
	return new Response(exportChatMarkdown(chat.messages, { title: chat.title }), {
		headers: {
			"content-type": "text/markdown; charset=utf-8",
			"content-disposition": `attachment; filename="${slugifyTitle(chat.title)}.md"`,
		},
	});
});
