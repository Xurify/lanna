import fs from "node:fs";
import { activeProfile, curriculumFile, shownProfiles } from "../../config.ts";
import { captionLanguageName } from "../core/language.ts";
import { activeLanguage, profileLanguage } from "./active-language.ts";
import { type CaptionCue, type VideoSourceInfo } from "../core/watch.ts";

export const code = () => activeLanguage().code;
export const captionLangs = (): string[] => [code(), ...(activeLanguage().captionFallbacks ?? []).map((f) => f.code)];

export interface CaptionTrack {
	baseUrl: string;
	languageCode: string;
	name?: string;
	// YouTube marks its automatic captions with kind 'asr'.
	kind?: string;
}

export interface VideoMeta {
	id: string;
	title: string;
	channel?: string;
	channelId?: string;
	description?: string;
	live?: boolean;
	durationSec: number;
	tracks: CaptionTrack[];
	via: "watch-page" | "innertube";
}

export interface FetchedCaptions {
	meta: { id: string; title: string; channel?: string; channelId?: string; durationSec: number };
	cues: CaptionCue[];
	source: VideoSourceInfo;
	raw?: { ext: "json" | "xml" | "vtt"; text: string };
}

interface ElsewhereProfile {
	profile: string;
	english: string;
}

export class NoCaptionsError extends Error {
	constructor(
		message: string,
		public readonly meta: { title: string; channel?: string; durationSec: number } | null,
		public readonly canTranscribe: boolean,
		public readonly elsewhere: ElsewhereProfile | null = null,
	) {
		super(message);
		this.name = "NoCaptionsError";
	}
}

// YouTube's automatic caption track is made from the audio, so it names the spoken language.
export function spokenLanguage(tracks: readonly CaptionTrack[]): string | null {
	const base = (t: CaptionTrack) => t.languageCode.toLowerCase().split("-")[0]!;
	const auto = tracks.find((t) => t.kind === "asr");
	if (auto) return base(auto);
	const all = new Set(tracks.map(base));
	return all.size === 1 ? [...all][0]! : null;
}

function elsewhereFor(spoken: string): ElsewhereProfile | null {
	for (const id of shownProfiles()) {
		if (id === activeProfile()) continue;
		const info = profileLanguage(id);
		if (info?.code === spoken && fs.existsSync(curriculumFile(id, "lexicon.json")))
			return { profile: id, english: info.english };
	}
	return null;
}

export function elsewhereProfile(tracks: readonly CaptionTrack[]): ElsewhereProfile | null {
	const spoken = spokenLanguage(tracks);
	return spoken ? elsewhereFor(spoken) : null;
}

export function notThisLanguage(
	spoken: string,
	meta: { title: string; channel?: string; durationSec: number } | null,
): NoCaptionsError {
	const elsewhere = elsewhereFor(spoken);
	const wanted = captionLangs().map(captionLanguageName).join(" or ");
	const why = elsewhere
		? `This video is in ${elsewhere.english}, not ${wanted}. It belongs in your ${elsewhere.english} profile.`
		: `This video is in ${captionLanguageName(spoken)}, not ${wanted}.`;
	return new NoCaptionsError(why, meta, false, elsewhere);
}
