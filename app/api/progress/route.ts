import { apiRoute, readJsonBody, tzOf } from "@/src/server/api-route";
import { adjustPractice, dismissReturnRamp, progressSummary, recordActivity, setGoal } from "@/src/server/lesson";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET(req: Request) {
	return Response.json(progressSummary(tzOf(req)));
});

export const PUT = apiRoute(async function PUT(req: Request) {
	const body = (await readJsonBody(req)) as { goal?: Record<string, unknown>; returnRamp?: unknown } | null;
	if (body?.returnRamp === "advance" || body?.returnRamp === "repeat" || body?.returnRamp === "recall")
		return Response.json(adjustPractice(body.returnRamp, tzOf(req)));
	if (body?.returnRamp === "dismiss") {
		return Response.json(dismissReturnRamp(tzOf(req)));
	}
	if (body?.goal && typeof body.goal === "object") {
		const g = body.goal;
		const level = typeof g.level === "string" ? (g.level as "A1" | "A2" | "B1" | "B2" | "C1") : undefined;
		const num = (v: unknown) => (typeof v === "number" ? v : undefined);
		const strs = (v: unknown) =>
			Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 8) : undefined;
		return Response.json(
			setGoal(
				{
					level,
					minutesPerDay: num(g.minutesPerDay),
					daysPerWeek: num(g.daysPerWeek),
					purposes: strs(g.purposes) as never,
					purposeNote: typeof g.purposeNote === "string" ? g.purposeNote.slice(0, 1000) : undefined,
					languages: strs(g.languages) as never,
					otherLanguages: strs(g.otherLanguages),
					languageLevels:
						g.languageLevels && typeof g.languageLevels === "object"
							? (Object.fromEntries(
									Object.entries(g.languageLevels as Record<string, unknown>)
										.filter(([, v]) => typeof v === "string")
										.slice(0, 32),
								) as never)
							: undefined,
					explainIn: (typeof g.explainIn === "string" ? [g.explainIn] : strs(g.explainIn)) as never,
					translateInto: typeof g.translateInto === "string" ? (g.translateInto as never) : undefined,
					prior: typeof g.prior === "string" ? (g.prior as never) : undefined,
					showParallels: typeof g.showParallels === "boolean" ? g.showParallels : undefined,
					onboarded: g.onboarded === true,
				},
				tzOf(req),
			),
		);
	}
	return Response.json({ message: "goal must be an object" }, { status: 400 });
});

const ACTIVITIES = new Set(["talk", "story", "tutor"]);

export const POST = apiRoute(async function POST(req: Request) {
	const body = (await readJsonBody(req)) as { activity?: unknown; unit?: unknown } | null;
	if (!body || !ACTIVITIES.has(body.activity as string))
		return Response.json({ message: "activity must be talk, story or tutor" }, { status: 400 });
	return Response.json(
		recordActivity(
			body.activity as "talk" | "story" | "tutor",
			typeof body.unit === "string" ? body.unit : undefined,
			tzOf(req),
		),
	);
});
