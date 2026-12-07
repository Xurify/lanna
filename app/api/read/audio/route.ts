/**
 * GET /api/read/audio — how many stories already have ElevenLabs audio for
 * every sentence, what the rest would cost, and the batch being made.
 * POST /api/read/audio — make the missing clips in the background
 * (src/server/story-audio.ts); 409 while a batch runs or with no key.
 */

import { apiRoute } from "@/src/server/api-route";
import { revoiceStories, startStoryAudio, StoryAudioError, storyAudioStatusAsync } from "@/src/server/story-audio";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async function GET() {
	return Response.json(await storyAudioStatusAsync());
});

export const POST = apiRoute(async function POST() {
	await revoiceStories();
	try {
		void startStoryAudio();
	} catch (error) {
		if (error instanceof StoryAudioError) return Response.json({ message: error.message }, { status: 409 });
		throw error;
	}
	return Response.json(await storyAudioStatusAsync(), { status: 202 });
});
