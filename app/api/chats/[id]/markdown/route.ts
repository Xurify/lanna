import { exportChatMarkdown, slugifyTitle } from "@/src/core";
import { apiRoute } from "@/src/server/api-route";
import { chatOr404 } from "@/src/server/chats";

export const GET = apiRoute(async (_request: Request, { params }: { params: Promise<{ id: string }> }) => {
	const { title, messages } = chatOr404((await params).id);
	return new Response(exportChatMarkdown(messages, { title }), {
		headers: {
			"content-type": "text/markdown; charset=utf-8",
			"content-disposition": `attachment; filename="${slugifyTitle(title)}.md"`,
		},
	});
});
