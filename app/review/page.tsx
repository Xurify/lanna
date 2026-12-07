import { ReviewSession } from "@/components/review-session";
import { progressSummary, reviewStatus } from "@/src/server";

export const metadata = { title: "Review" };

export const dynamic = "force-dynamic";

export default function ReviewPage() {
	const timezoneOffset = new Date().getTimezoneOffset();
	let initialStatus = null;
	let initialSummary = null;
	try {
		initialStatus = reviewStatus(new Date(), timezoneOffset, { mint: false });
	} catch {
		initialStatus = null;
	}
	try {
		initialSummary = progressSummary(timezoneOffset);
	} catch {
		initialSummary = null;
	}
	return <ReviewSession initialStatus={initialStatus} initialSummary={initialSummary} />;
}
