"use client";

import { useEffect, useRef, useState } from "react";
import { PlayIcon, SquareIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
	CLIP_MAX_SECONDS,
	CLIP_SOURCE_MAX_BYTES,
	defaultClip,
	encodeClipWav,
	formatClipTime,
	moveClipEdge,
	nearestEdge,
	waveformPeaks,
	type ClipEdge,
	type ClipRange,
} from "@/src/core";

const BARS = 96;
const KEY_STEP_SECONDS = 0.1;
const PAGE_STEP_SECONDS = 1;

interface DecodedClip {
	buffer: AudioBuffer;
	channels: Float32Array[];
	sampleRate: number;
	duration: number;
	peaks: number[];
}

async function decodeFile(file: File): Promise<DecodedClip> {
	if (file.size > CLIP_SOURCE_MAX_BYTES) {
		throw new Error(`Pick a file under ${Math.round(CLIP_SOURCE_MAX_BYTES / 1024 / 1024)} MB.`);
	}
	const context = new AudioContext();
	try {
		const buffer = await context.decodeAudioData(await file.arrayBuffer());
		const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
		return {
			buffer,
			channels,
			sampleRate: buffer.sampleRate,
			duration: buffer.duration,
			peaks: waveformPeaks(channels, BARS),
		};
	} catch {
		throw new Error("This browser cannot read that file as audio. Try an MP3, WAV or OGG.");
	} finally {
		void context.close();
	}
}

/** Pick the part of a sound file to keep: drag either edge on the waveform, preview it, then save it as a WAV. */
export function ClipTrimmer({
	file,
	onSave,
	onCancel,
}: {
	file: File;
	onSave: (clip: File) => Promise<void>;
	onCancel: () => void;
}) {
	const [decoded, setDecoded] = useState<DecodedClip | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [range, setRange] = useState<ClipRange>({ start: 0, end: 0 });
	const [playing, setPlaying] = useState(false);
	const [saving, setSaving] = useState(false);
	const [dragEdge, setDragEdge] = useState<ClipEdge | null>(null);
	const waveRef = useRef<HTMLDivElement>(null);
	const playback = useRef<{ context: AudioContext; source: AudioBufferSourceNode } | null>(null);

	useEffect(() => {
		let live = true;
		decodeFile(file).then(
			(clip) => {
				if (!live) return;
				setDecoded(clip);
				setRange(defaultClip(clip.duration));
			},
			(err: unknown) => live && setError(err instanceof Error ? err.message : "Could not read that file."),
		);
		return () => {
			live = false;
		};
	}, [file]);

	const stop = () => {
		const current = playback.current;
		playback.current = null;
		setPlaying(false);
		if (!current) return;
		current.source.onended = null;
		try {
			current.source.stop();
		} catch {}
		void current.context.close();
	};

	useEffect(() => stop, []);

	const play = () => {
		if (!decoded) return;
		stop();
		const context = new AudioContext();
		const source = context.createBufferSource();
		source.buffer = decoded.buffer;
		source.connect(context.destination);
		source.onended = stop;
		source.start(0, range.start, range.end - range.start);
		playback.current = { context, source };
		setPlaying(true);
	};

	const move = (edge: ClipEdge, to: number) => {
		if (!decoded) return;
		stop();
		setRange((r) => moveClipEdge(r, edge, to, decoded.duration));
	};

	const timeAt = (clientX: number) => {
		const rect = waveRef.current?.getBoundingClientRect();
		if (!rect || !decoded || !rect.width) return 0;
		return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * decoded.duration;
	};

	const save = async () => {
		if (!decoded) return;
		stop();
		setSaving(true);
		setError(null);
		try {
			const wav = encodeClipWav(decoded.channels, decoded.sampleRate, range);
			const name = `${file.name.replace(/\.[^.]+$/, "")}.wav`;
			await onSave(new File([wav], name, { type: "audio/wav" }));
		} catch (err) {
			setError(err instanceof Error ? err.message : "Could not save the clip.");
			setSaving(false);
		}
	};

	if (!decoded) {
		return (
			<div className="flex min-h-[9.5rem] flex-col justify-center gap-3" data-testid="clip-trimmer">
				<p className={cn("text-xs", error ? "text-destructive" : "text-muted-foreground")}>
					{error ?? `Reading ${file.name}`}
				</p>
				{error && (
					<div>
						<Button type="button" size="sm" variant="outline" onClick={onCancel}>
							Choose another file
						</Button>
					</div>
				)}
			</div>
		);
	}

	const share = (t: number) => `${(t / decoded.duration) * 100}%`;
	const length = range.end - range.start;
	const longFile = decoded.duration > CLIP_MAX_SECONDS;

	const handle = (edge: ClipEdge) => (
		<div
			role="slider"
			tabIndex={0}
			aria-label={edge === "start" ? "Clip start" : "Clip end"}
			aria-valuemin={0}
			aria-valuemax={Math.round(decoded.duration * 10) / 10}
			aria-valuenow={Math.round(range[edge] * 10) / 10}
			aria-valuetext={formatClipTime(range[edge])}
			data-testid={`clip-${edge}`}
			className="group absolute inset-y-0 z-10 flex w-11 -translate-x-1/2 cursor-ew-resize touch-none justify-center outline-none"
			style={{ left: share(range[edge]) }}
			onKeyDown={(e) => {
				const step =
					e.key === "ArrowRight" || e.key === "ArrowUp"
						? KEY_STEP_SECONDS
						: e.key === "ArrowLeft" || e.key === "ArrowDown"
							? -KEY_STEP_SECONDS
							: e.key === "PageUp"
								? PAGE_STEP_SECONDS
								: e.key === "PageDown"
									? -PAGE_STEP_SECONDS
									: null;
				const to =
					e.key === "Home" ? 0 : e.key === "End" ? decoded.duration : step === null ? null : range[edge] + step;
				if (to === null) return;
				e.preventDefault();
				move(edge, to);
			}}
		>
			<span className="h-full w-0.5 rounded-full bg-teal" />
			<span className="absolute top-1/2 h-6 w-2.5 -translate-y-1/2 rounded-sm bg-card shadow-[0_0_0_1.5px_var(--q-teal)] group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-teal" />
		</div>
	);

	return (
		<div className="flex flex-col gap-3" data-testid="clip-trimmer">
			<div className="flex items-baseline justify-between gap-3">
				<span className="min-w-0 overflow-x-clip text-ellipsis whitespace-nowrap font-ui text-xs font-medium text-foreground">
					{file.name}
				</span>
				<span className="q-num shrink-0 text-xs text-muted-foreground" data-testid="clip-length">
					{formatClipTime(range.start)} to {formatClipTime(range.end)} · {length.toFixed(1)} s
				</span>
			</div>

			<div
				ref={waveRef}
				className="relative h-16 cursor-pointer touch-none select-none rounded-md bg-card"
				data-testid="clip-wave"
				onPointerDown={(e) => {
					e.preventDefault();
					e.currentTarget.setPointerCapture(e.pointerId);
					const at = timeAt(e.clientX);
					const edge = nearestEdge(range, at);
					setDragEdge(edge);
					move(edge, at);
				}}
				onPointerMove={(e) => {
					if (dragEdge) move(dragEdge, timeAt(e.clientX));
				}}
				onPointerUp={() => setDragEdge(null)}
				onPointerCancel={() => setDragEdge(null)}
			>
				<div className="absolute inset-0 flex items-center gap-px px-0" aria-hidden="true">
					{decoded.peaks.map((peak, i) => {
						const t = ((i + 0.5) / decoded.peaks.length) * decoded.duration;
						const inside = t >= range.start && t <= range.end;
						return (
							<span
								key={i}
								className={cn("flex-1 rounded-full", inside ? "bg-teal" : "bg-ink-4")}
								style={{ height: `${Math.max(4, peak * 88)}%` }}
							/>
						);
					})}
				</div>
				<div
					className="pointer-events-none absolute inset-y-0 rounded-sm bg-teal/10"
					style={{ left: share(range.start), width: share(length) }}
					aria-hidden="true"
				/>
				{handle("start")}
				{handle("end")}
			</div>

			<p className="text-xs text-muted-foreground">
				{longFile
					? `Drag the edges to pick up to ${CLIP_MAX_SECONDS} seconds. Only that part is saved, so it plays the same on every device.`
					: "Drag the edges to cut silence. Only that part is saved."}
			</p>

			{error && <p className="text-xs text-destructive">{error}</p>}

			<div className="flex flex-wrap items-center gap-2">
				<Button type="button" size="sm" variant="outline" onClick={playing ? stop : play} data-testid="clip-preview">
					{playing ? <SquareIcon /> : <PlayIcon />}
					{playing ? "Stop" : "Preview"}
				</Button>
				<span className="flex-1" />
				<Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={saving}>
					Cancel
				</Button>
				<Button type="button" size="sm" onClick={save} disabled={saving} data-testid="clip-save">
					{saving ? "Saving" : "Save clip"}
				</Button>
			</div>
		</div>
	);
}
