import { ListenPlayer } from "@/components/listen/listen-player";
import type { ListenPlan } from "@/src/core";
import { cheatsheetStore, listenFor, sheetListenFor } from "@/src/server";

export const metadata = { title: "Listen" };

export const dynamic = "force-dynamic";

/** Listen: ten sentences the learner can follow, heard first and typed.
 *  The plan is built here, with the page, so the
 *  first sentence is in the first HTML and never swaps after load. */
export default async function ListenPage({
	searchParams,
}: {
	searchParams: Promise<{ sheet?: string; section?: string; count?: string }>;
}) {
	const { sheet: sheetId, section, count: rawCount } = await searchParams;
	const parsedCount = rawCount ? Number(rawCount) : NaN;
	const count =
		Number.isFinite(parsedCount) && parsedCount > 0 ? Math.max(3, Math.min(20, Math.round(parsedCount))) : undefined;
	if (sheetId) {
		const sheet = cheatsheetStore.get(sheetId);
		const plan = sheet ? sheetListenFor(sheet, { section }) : null;
		return (
			<ListenPlayer
				key={`${sheetId}:${section ?? ""}`}
				initialPlan={plan && plan.items.length > 0 ? plan : null}
				sheet={{ id: sheetId, title: sheet?.title ?? "", ...(section ? { section } : {}) }}
			/>
		);
	}
	let plan: ListenPlan | null = null;
	try {
		plan = listenFor(undefined, new Date(), undefined, count !== undefined ? { count } : undefined);
		if (plan.items.length === 0) plan = null;
	} catch {
		plan = null;
	}
	return <ListenPlayer key={count ? `count-${count}` : "default"} initialPlan={plan} count={count} />;
}
