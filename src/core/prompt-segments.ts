export const FRAGMENT_RE = /^\d+-[\w.-]+\.md$/;

export type PromptAgent = "chat";

export interface PromptSegmentInfo {
	path: string;
	sourceText: string;
	overrideText: string | null;
	enabled: boolean;
	shared: boolean;
}

export function isValidSegmentPath(segmentPath: string): boolean {
	const m = /^(chat|shared|language)\/([\w.-]+\.md)$/.exec(segmentPath);
	if (!m || m[2] === undefined) return false;
	return FRAGMENT_RE.test(m[2]);
}
