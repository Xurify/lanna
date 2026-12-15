import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isWithinDir } from "../src/core/path-safety.ts";
import type { VideoIndexEntry, VideoRecord } from "../src/core/watch.ts";
import {
	buildWatchFixtures,
	FIXTURE_JPG_BASE64,
	FIXTURE_MP4_BASE64,
	FIXTURE_TIKTOK_ID,
} from "./fixtures/watch-media.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function videoIndexEntryOf(video: VideoRecord): VideoIndexEntry {
	return {
		id: video.id,
		title: video.title,
		...(video.channel ? { channel: video.channel } : {}),
		...(video.channelId ? { channelId: video.channelId } : {}),
		durationSec: video.durationSec,
		level: video.level,
		createdAt: video.createdAt,
		coverage: video.coverage,
		...(video.measure ? { measure: video.measure } : {}),
		wordCount: video.wordCount,
		segments: video.segments.length,
		preTeach: video.preTeach.map((word) => word.lemma),
		source: video.source.kind,
		model: video.usage.model,
		lang: video.lang,
		trackLang: video.source.trackLang,
		...(video.coverageEstimated ? { estimated: true } : {}),
		...(video.fragment ? { fragment: video.fragment } : {}),
	};
}

export async function seedWatchFixtures(
	dataDir: string,
	profile = "slovak",
): Promise<{
	videosWritten: number;
	creatorsWritten: number;
	scansWritten: number;
	tiktokClipBytes: number;
}> {
	if (!dataDir) throw new Error("set LANNA_DATA_DIR to a scratch folder first");
	if (isWithinDir(ROOT, dataDir)) {
		throw new Error(`refusing ${dataDir}: it is inside the repo, where your real data/ lives`);
	}

	const mediaDir = path.join(path.resolve(dataDir), "profiles", profile, "media");
	const prepDir = path.join(mediaDir, "prep");
	const sectionsDir = path.join(mediaDir, "sections");
	const audioDir = path.join(mediaDir, "audio");
	const discoverDir = path.join(mediaDir, "discover");
	for (const directory of [mediaDir, prepDir, sectionsDir, audioDir, discoverDir]) {
		fs.mkdirSync(directory, { recursive: true });
	}

	const fixtures = buildWatchFixtures();
	const indexFile = path.join(mediaDir, "index.jsonl");
	let videosWritten = 0;
	for (const video of fixtures.videos) {
		const recordPath = path.join(mediaDir, `${video.id}.json`);
		if (!fs.existsSync(recordPath)) {
			fs.writeFileSync(recordPath, JSON.stringify(video, null, "\t"), "utf-8");
			fs.appendFileSync(indexFile, `${JSON.stringify(videoIndexEntryOf(video))}\n`, "utf-8");
			videosWritten += 1;
		}
	}

	const prepFile = path.join(prepDir, `${fixtures.prep.videoId}.json`);
	if (!fs.existsSync(prepFile)) {
		fs.writeFileSync(prepFile, JSON.stringify(fixtures.prep, null, 2), "utf-8");
	}
	const sectionsFile = path.join(sectionsDir, `${fixtures.sections.videoId}.json`);
	if (!fs.existsSync(sectionsFile)) {
		fs.writeFileSync(sectionsFile, JSON.stringify(fixtures.sections, null, 2), "utf-8");
	}

	const mp4Path = path.join(audioDir, `${FIXTURE_TIKTOK_ID}.mp4`);
	const jpgPath = path.join(audioDir, `${FIXTURE_TIKTOK_ID}.jpg`);
	const mp4Buffer = Buffer.from(FIXTURE_MP4_BASE64, "base64");
	if (!fs.existsSync(mp4Path)) fs.writeFileSync(mp4Path, mp4Buffer);
	if (!fs.existsSync(jpgPath)) fs.writeFileSync(jpgPath, Buffer.from(FIXTURE_JPG_BASE64, "base64"));

	const creatorsFile = path.join(discoverDir, "creators.json");
	let creatorsWritten = 0;
	if (!fs.existsSync(creatorsFile)) {
		fs.writeFileSync(
			creatorsFile,
			JSON.stringify(
				{
					creators: fixtures.creators,
					keepReady: true,
					refreshedAt: new Date().toISOString(),
				},
				null,
				"\t",
			),
			"utf-8",
		);
		creatorsWritten = fixtures.creators.length;
	}

	const scansFile = path.join(discoverDir, "scans.json");
	let scansWritten = 0;
	if (!fs.existsSync(scansFile)) {
		fs.writeFileSync(scansFile, JSON.stringify(fixtures.scans, null, "\t"), "utf-8");
		scansWritten = Object.keys(fixtures.scans).length;
	}

	return {
		videosWritten,
		creatorsWritten,
		scansWritten,
		tiktokClipBytes: mp4Buffer.byteLength,
	};
}

function isDirectExecution(): boolean {
	if (!process.argv[1]) return false;
	try {
		return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(path.resolve(process.argv[1]));
	} catch {
		return import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
	}
}

if (isDirectExecution()) {
	const dataDir = process.env.LANNA_DATA_DIR ?? "";
	const profile = process.env.LANNA_PROFILE ?? "slovak";
	seedWatchFixtures(dataDir, profile)
		.then((result) => {
			console.log(
				`watch fixtures: ${result.videosWritten} videos, ${result.creatorsWritten} creators, ${result.scansWritten} scans, TikTok MP4 ${result.tiktokClipBytes} B`,
			);
		})
		.catch((error: unknown) => {
			console.error(error instanceof Error ? error.message : error);
			process.exit(1);
		});
}
