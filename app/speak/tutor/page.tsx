import { SpeakPlayer } from "@/components/speak/speak-player";
import { ScriptPlayer } from "@/components/speak/script-player";
import { scriptFor } from "@/src/core";
import { activeLanguage, speakState } from "@/src/server";

export const metadata = { title: "Speak with a tutor" };

export const dynamic = "force-dynamic";

export default async function SpeakTutorPage({
	searchParams,
}: {
	searchParams: Promise<{ scene?: string; mode?: string }>;
}) {
	const { scene, mode } = await searchParams;
	const sceneId = scene && /^[a-z]+$/.test(scene) ? scene : null;
	const language = activeLanguage();
	const lang = { id: language.id, tag: language.tag };
	if (mode === "script" && sceneId && scriptFor(sceneId, lang.id)) {
		return <ScriptPlayer key={`script-${sceneId}`} sceneId={sceneId} langId={lang.id} />;
	}
	let state = null;
	try {
		state = speakState();
	} catch {
		state = null;
	}
	return (
		<SpeakPlayer
			key={scene ?? "pick"}
			initialState={state}
			sceneId={sceneId}
			typed={mode === "typed"}
			sceneLang={lang}
		/>
	);
}
