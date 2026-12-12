import { redirect } from "next/navigation";
import { SpeakHome } from "@/components/speak/speak-home";
import { liveAvailabilityNow, scoredChapterScene, upcomingSpeakTargetLadder } from "@/src/server";

export const metadata = { title: "Speak" };

export const dynamic = "force-dynamic";

export default async function SpeakPage({
	searchParams,
}: {
	searchParams: Promise<{ scene?: string; mode?: string }>;
}) {
	const { scene, mode } = await searchParams;
	if (scene || mode) {
		const forward = new URLSearchParams();
		if (scene) forward.set("scene", scene);
		if (mode) forward.set("mode", mode);
		redirect(`/speak/tutor?${forward.toString()}`);
	}
	return (
		<SpeakHome
			chapterScene={scoredChapterScene()}
			live={liveAvailabilityNow()}
			initialLadder={upcomingSpeakTargetLadder(new Date().getTimezoneOffset())}
		/>
	);
}
