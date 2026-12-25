import { apiRoute, readJsonBody, publicErrorMessage } from "@/src/server/api-route";
import { examFor, ExamLocked, recordExam } from "@/src/server/exam";

export const dynamic = "force-dynamic";

const fail = (err: unknown) =>
	Response.json({ message: publicErrorMessage(err) }, { status: err instanceof ExamLocked ? 403 : 404 });

export const GET = apiRoute(async function GET(req: Request) {
	const url = new URL(req.url);
	const chapter = url.searchParams.get("chapter");
	if (!chapter) return Response.json({ message: "chapter is required" }, { status: 400 });
	const seed = Number(url.searchParams.get("seed"));
	try {
		return Response.json(examFor(chapter, Number.isFinite(seed) && seed > 0 ? seed : Date.now()));
	} catch (err) {
		return fail(err);
	}
});

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as {
		chapter?: unknown;
		seed?: unknown;
		answers?: unknown;
		tz?: unknown;
	} | null;
	if (!body || typeof body.chapter !== "string")
		return Response.json({ message: "chapter is required" }, { status: 400 });
	if (typeof body.seed !== "number" || !Number.isFinite(body.seed))
		return Response.json({ message: "seed is required" }, { status: 400 });
	const answers = Array.isArray(body.answers) ? body.answers.slice(0, 64) : [];
	try {
		return Response.json(
			recordExam({
				chapterId: body.chapter,
				seed: body.seed,
				answers,
				...(typeof body.tz === "number" && Number.isFinite(body.tz) ? { tz: body.tz } : {}),
			}),
		);
	} catch (err) {
		return fail(err);
	}
});
