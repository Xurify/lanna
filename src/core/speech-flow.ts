export interface FlowSample {
	atMs: number;
	active: boolean;
}

export interface FlowSegment {
	kind: "voice" | "pause";
	startMs: number;
	endMs: number;
}

export interface FlowSummary {
	totalMs: number;
	voiceMs: number;
	pauseMs: number;
	talkingShare: number;
	longestPauseMs: number;
	longestPauseAtMs: number | null;
	pausesOver1s: number;
	stallsOver2500ms: number;
	segments: FlowSegment[];
}

export interface FlowAnalysisOptions {
	minPauseMs?: number;
	stallThresholdMs?: number;
	longPauseMs?: number;
}

export interface PassSnapshot {
	wpm: number;
	talkingShare: number;
	longestPauseMs: number;
	targetsHit: number;
	targetsTotal: number;
}

export interface PassDelta {
	wpmDelta: number;
	talkingShareDelta: number;
	longestPauseDeltaMs: number;
	targetsDelta: number;
}

// 350 ms bridges intra-clause syllable gaps without hiding hesitation pauses (Kormos & Dénes 2004).
const DEFAULT_MIN_PAUSE_MS = 350;
const DEFAULT_LONG_PAUSE_MS = 1000;
const DEFAULT_STALL_THRESHOLD_MS = 2500;

export function analyzeSpeechFlow(
	samples: readonly FlowSample[],
	totalMs: number,
	options: FlowAnalysisOptions = {},
): FlowSummary {
	const clampedTotalMs = Math.max(0, Math.round(totalMs));
	const minPauseMs = options.minPauseMs ?? DEFAULT_MIN_PAUSE_MS;
	const longPauseMs = options.longPauseMs ?? DEFAULT_LONG_PAUSE_MS;
	const stallThresholdMs = options.stallThresholdMs ?? DEFAULT_STALL_THRESHOLD_MS;

	if (clampedTotalMs === 0 || samples.length === 0) {
		return {
			totalMs: clampedTotalMs,
			voiceMs: 0,
			pauseMs: clampedTotalMs,
			talkingShare: 0,
			longestPauseMs: 0,
			longestPauseAtMs: null,
			pausesOver1s: 0,
			stallsOver2500ms: 0,
			segments: clampedTotalMs > 0 ? [{ kind: "pause", startMs: 0, endMs: clampedTotalMs }] : [],
		};
	}

	const ordered = [...samples]
		.map((sample) => ({
			atMs: Math.max(0, Math.min(clampedTotalMs, Math.round(sample.atMs))),
			active: sample.active,
		}))
		.sort((first, second) => first.atMs - second.atMs);

	const rawSegments: FlowSegment[] = [];
	for (let index = 0; index < ordered.length; index++) {
		const current = ordered[index]!;
		const nextAtMs = index + 1 < ordered.length ? ordered[index + 1]!.atMs : clampedTotalMs;
		const startMs = index === 0 ? 0 : current.atMs;
		const endMs = Math.max(startMs, nextAtMs);
		if (endMs <= startMs) continue;
		const kind: "voice" | "pause" = current.active ? "voice" : "pause";
		const previous = rawSegments[rawSegments.length - 1];
		if (previous && previous.kind === kind) {
			previous.endMs = endMs;
		} else {
			rawSegments.push({ kind, startMs, endMs });
		}
	}

	const smoothed: FlowSegment[] = [];
	for (let index = 0; index < rawSegments.length; index++) {
		const segment = rawSegments[index]!;
		const duration = segment.endMs - segment.startMs;
		const previous = smoothed[smoothed.length - 1];
		const next = rawSegments[index + 1];
		const isBriefInteriorPause =
			segment.kind === "pause" && duration < minPauseMs && previous?.kind === "voice" && next?.kind === "voice";
		if (isBriefInteriorPause) {
			previous.endMs = segment.endMs;
			continue;
		}
		if (previous && previous.kind === segment.kind) {
			previous.endMs = segment.endMs;
		} else {
			smoothed.push({ ...segment });
		}
	}

	let voiceMs = 0;
	let pauseMs = 0;
	let longestPauseMs = 0;
	let longestPauseAtMs: number | null = null;
	let pausesOver1s = 0;
	let stallsOver2500ms = 0;

	const firstVoiceIndex = smoothed.findIndex((segment) => segment.kind === "voice");
	const lastVoiceIndex = findLastIndex(smoothed, (segment) => segment.kind === "voice");

	for (let index = 0; index < smoothed.length; index++) {
		const segment = smoothed[index]!;
		const duration = Math.max(0, segment.endMs - segment.startMs);
		if (segment.kind === "voice") {
			voiceMs += duration;
		} else {
			pauseMs += duration;
			const isInteriorOrLeading = firstVoiceIndex !== -1 && index >= firstVoiceIndex && index <= lastVoiceIndex;
			const countsAsPause =
				isInteriorOrLeading || (firstVoiceIndex !== -1 && index < firstVoiceIndex && duration >= longPauseMs);
			if (countsAsPause) {
				if (duration >= longPauseMs) pausesOver1s++;
				if (duration >= stallThresholdMs) stallsOver2500ms++;
				if (duration > longestPauseMs) {
					longestPauseMs = duration;
					longestPauseAtMs = segment.startMs;
				}
			}
		}
	}

	const talkingShare = clampedTotalMs > 0 ? Math.min(1, Math.max(0, voiceMs / clampedTotalMs)) : 0;

	return {
		totalMs: clampedTotalMs,
		voiceMs,
		pauseMs,
		talkingShare,
		longestPauseMs,
		longestPauseAtMs,
		pausesOver1s,
		stallsOver2500ms,
		segments: smoothed,
	};
}

function findLastIndex<Item>(list: readonly Item[], predicate: (item: Item) => boolean): number {
	for (let index = list.length - 1; index >= 0; index--) {
		if (predicate(list[index]!)) return index;
	}
	return -1;
}

export function countSpokenWords(transcript: string): number {
	const matches = transcript.normalize("NFC").match(/[\p{L}\p{N}]+/gu);
	return matches ? matches.length : 0;
}

export function spokenWordsPerMinute(transcript: string, totalMs: number): number {
	const words = countSpokenWords(transcript);
	if (words === 0 || totalMs <= 0) return 0;
	return Math.round(words / (totalMs / 60_000));
}

export function computePassDelta(first: PassSnapshot, second: PassSnapshot): PassDelta {
	return {
		wpmDelta: second.wpm - first.wpm,
		talkingShareDelta: Math.round((second.talkingShare - first.talkingShare) * 100),
		longestPauseDeltaMs: second.longestPauseMs - first.longestPauseMs,
		targetsDelta: second.targetsHit - first.targetsHit,
	};
}
