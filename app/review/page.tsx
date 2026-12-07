import { ReviewSession } from "@/components/review-session";
import { progressSummary, reviewStatus } from "@/src/server";

export const metadata = { title: "Review" };

export const dynamic = "force-dynamic";

export default async function ReviewPage({
	searchParams,
}: {
	searchParams: Promise<{ limit?: string; mode?: string }>;
}) {
	const { limit: rawLimit, mode } = await searchParams;
	const parsedLimit = rawLimit ? Number(rawLimit) : NaN;
	const limit = Number.isFinite(parsedLimit) && parsedLimit >= 1 ? Math.min(100, Math.round(parsedLimit)) : undefined;
	const baseline = mode === "baseline";
	const timezoneOffset = new Date().getTimezoneOffset();
	let initialStatus = null;
	let initialSummary = null;
	try {
		initialStatus = reviewStatus(new Date(), timezoneOffset, { mint: false, baseline });
	} catch {
		initialStatus = null;
	}
	try {
		initialSummary = progressSummary(timezoneOffset);
	} catch {
		initialSummary = null;
	}
	return (
		<ReviewSession initialStatus={initialStatus} initialSummary={initialSummary} limit={limit} baseline={baseline} />
	);
}
