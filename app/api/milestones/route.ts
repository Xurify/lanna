import { apiRoute, readJsonBody, publicErrorMessage, tzOf } from "@/src/server/api-route";
import { addCustomMilestone, milestonesReport, setMilestoneHidden } from "@/src/server/milestones";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET(req: Request) {
	return Response.json(milestonesReport(new Date(), tzOf(req)));
});

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as { text?: unknown } | null;
	if (!body || typeof body.text !== "string")
		return Response.json({ message: "text must be a string" }, { status: 400 });
	try {
		const { record, reused } = await addCustomMilestone(body.text);
		return Response.json({ id: record.def.id, reused, report: milestonesReport(new Date(), tzOf(req)) });
	} catch (err) {
		return Response.json({ message: publicErrorMessage(err) }, { status: 422 });
	}
});

export const DELETE = apiRoute(async function DELETE(req: Request) {
	const id = new URL(req.url).searchParams.get("id") ?? "";
	const removed = setMilestoneHidden(id, true);
	if (!removed) return Response.json({ message: "That milestone is not on your list." }, { status: 404 });
	return Response.json({ removed, report: milestonesReport(new Date(), tzOf(req)) });
});

export const PATCH = apiRoute(async function PATCH(req: Request) {
	const body = (await readJsonBody(req)) as { id?: unknown } | null;
	if (!body || typeof body.id !== "string") return Response.json({ message: "id must be a string" }, { status: 400 });
	if (!setMilestoneHidden(body.id, false))
		return Response.json({ message: "That milestone is not on your list." }, { status: 404 });
	return Response.json({ report: milestonesReport(new Date(), tzOf(req)) });
});
