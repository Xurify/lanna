import { TtlMemo, type CreatorVideo, type FragmentAnalysis } from "@/src/core";

export const creatorListings = new TtlMemo<CreatorVideo[]>({ ttlMs: 10 * 60_000, max: 40 });

export const fragmentAnalyses = new TtlMemo<FragmentAnalysis>({ ttlMs: 2 * 60_000, max: 6 });

export function forgetWatchCaches(): void {
	creatorListings.forget();
	fragmentAnalyses.forget();
}
