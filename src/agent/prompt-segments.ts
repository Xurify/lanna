import fs from "node:fs";
import path from "node:path";
import { activeProfile, PATHS, PROMPTS_OVERRIDE_DIR, curriculumFile } from "../../config.ts";
import { FRAGMENT_RE, isValidSegmentPath, type PromptAgent, type PromptSegmentInfo } from "../core/prompt-segments.ts";

const PROMPTS_DIR = path.join(PATHS.root, "src", "agent", "prompts");

const CHAT_SHARED_FRAGMENTS = ["10-voice.md", "15-accuracy.md"];

function overrideFileFor(segmentPath: string): string {
	return path.join(PROMPTS_OVERRIDE_DIR, ...segmentPath.split("/"));
}

function readPromptOverride(segmentPath: string): string | null {
	if (!isValidSegmentPath(segmentPath)) return null;
	try {
		return fs.readFileSync(overrideFileFor(segmentPath), "utf-8");
	} catch {
		return null;
	}
}

export function listSourceSegments(agent: PromptAgent): Array<{ path: string; shared: boolean; file: string }> {
	const segments: Array<{ path: string; shared: boolean; file: string }> = [];
	const dir = path.join(PROMPTS_DIR, agent);
	if (fs.existsSync(dir)) {
		const fragments = fs
			.readdirSync(dir)
			.filter((f) => FRAGMENT_RE.test(f))
			.sort();
		for (const f of fragments) {
			segments.push({ path: `${agent}/${f}`, shared: false, file: path.join(dir, f) });
		}
	}
	const languageDir = path.join(PROMPTS_DIR, "language");
	if (fs.existsSync(languageDir)) {
		const own = fs
			.readdirSync(languageDir)
			.filter((f) => FRAGMENT_RE.test(f) && f.replace(/^\d+-/, "").replace(/\.md$/, "") === activeProfile())
			.sort();
		for (const f of own) segments.push({ path: `language/${f}`, shared: true, file: path.join(languageDir, f) });
	}
	const added = curriculumFile(activeProfile(), "prompt.md");
	if (!segments.some((s) => s.path.startsWith("language/")) && fs.existsSync(added)) {
		segments.push({ path: `language/10-${activeProfile()}.md`, shared: true, file: added });
	}
	const sharedDir = path.join(PROMPTS_DIR, "shared");
	if (fs.existsSync(sharedDir)) {
		const allow = agent === "chat" ? CHAT_SHARED_FRAGMENTS : null;
		const sharedFragments = fs
			.readdirSync(sharedDir)
			.filter((f) => FRAGMENT_RE.test(f) && (allow === null || allow.includes(f)))
			.sort();
		for (const f of sharedFragments) {
			segments.push({ path: `shared/${f}`, shared: true, file: path.join(sharedDir, f) });
		}
	}
	return segments;
}

export function effectivePromptSegments(agent: PromptAgent, switches: Record<string, boolean>): PromptSegmentInfo[] {
	return listSourceSegments(agent).map((segment) => {
		let sourceText: string;
		try {
			sourceText = fs.readFileSync(segment.file, "utf-8");
		} catch {
			sourceText = "";
		}
		const overrideText = readPromptOverride(segment.path);
		return {
			path: segment.path,
			sourceText,
			overrideText,
			enabled: switches[segment.path] === true && overrideText !== null,
			shared: segment.shared,
		};
	});
}

export function allSegmentPaths(): string[] {
	const paths = new Set<string>();
	for (const segment of listSourceSegments("chat")) paths.add(segment.path);
	return [...paths].sort();
}
