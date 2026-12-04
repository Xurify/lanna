import { ReviewSession } from "@/components/review-session";

export const metadata = { title: "Review" };

/** Spaced review: cloze cards from the dictionary, FSRS-scheduled. */
export default async function ReviewPage({
	searchParams,
}: {
	searchParams: Promise<{ limit?: string; mode?: string }>;
}) {
	const { limit: rawLimit, mode } = await searchParams;
	const parsedLimit = rawLimit ? Number(rawLimit) : NaN;
	const limit = Number.isFinite(parsedLimit) && parsedLimit >= 1 ? Math.min(100, Math.round(parsedLimit)) : undefined;
	return <ReviewSession limit={limit} baseline={mode === "baseline"} />;
}
