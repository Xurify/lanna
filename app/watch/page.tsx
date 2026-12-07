import { WatchPlayer } from "@/components/watch/watch-player";
import { isShelfTab } from "@/components/watch/shelf-tab";
import { currentVideo, discoverState, watchState, watchTargetLadder } from "@/src/server";

export const metadata = { title: "Media" };

export const dynamic = "force-dynamic";

export default async function WatchPage({
	searchParams,
}: {
	searchParams: Promise<{ id?: string; url?: string; tab?: string }>;
}) {
	const { id, url, tab } = await searchParams;
	let state = null;
	let video = null;
	let discover = null;
	let ladder = null;
	try {
		const offset = new Date().getTimezoneOffset();
		state = watchState(offset);
		if (id) {
			video = currentVideo(id);
			if (video) ladder = watchTargetLadder(video.id, offset);
		}
	} catch {
		state = null;
	}
	try {
		discover = discoverState();
	} catch {
		discover = null;
	}
	return (
		<WatchPlayer
			key={id ?? url ?? "shelf"}
			initial={state}
			initialVideo={video}
			initialUrl={url ?? null}
			initialDiscover={discover}
			initialLadder={ladder}
			initialTab={isShelfTab(tab) ? tab : undefined}
		/>
	);
}
