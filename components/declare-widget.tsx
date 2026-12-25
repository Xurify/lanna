"use client";

import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { SendReply } from "@/components/chat/send-reply";
import { SECONDARY, SMALL } from "@/components/ui/learn-buttons";
import { cn } from "@/lib/utils";
import { practiceReport, type PracticeWidget } from "@/src/core";

const PALETTE_VARS = {
	bg: "--q-bg",
	card: "--q-card",
	well: "--q-well",
	well2: "--q-well-2",
	line: "--q-line",
	line2: "--q-line-2",
	ink: "--q-ink",
	ink2: "--q-ink-2",
	ink3: "--q-ink-3",
	teal: "--q-teal",
	teal2: "--q-teal-2",
	tealWash: "--q-teal-wash",
	tealLine: "--q-teal-line",
	onTeal: "--q-on-teal",
	miss: "--q-miss",
	missWash: "--q-miss-wash",
} as const;

type Palette = Record<keyof typeof PALETTE_VARS, number>;

const MIN_HEIGHT = 160;
const MAX_HEIGHT = 720;
const BOTTOM_ROOM = 12;

let probe: CanvasRenderingContext2D | null = null;

function colorNumber(css: string): number | null {
	probe ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
	if (!probe || !css) return null;
	probe.clearRect(0, 0, 1, 1);
	probe.fillStyle = "#000";
	probe.fillStyle = css;
	probe.fillRect(0, 0, 1, 1);
	const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
	return (r! << 16) | (g! << 8) | b!;
}

function readPalette(el: Element): Palette | null {
	const swatch = el.appendChild(document.createElement("span"));
	const style = getComputedStyle(swatch);
	const palette: Partial<Palette> = {};
	for (const [key, name] of Object.entries(PALETTE_VARS)) {
		swatch.style.color = `var(${name})`;
		const color = colorNumber(style.color);
		if (color !== null) palette[key as keyof Palette] = color;
	}
	swatch.remove();
	return Object.keys(palette).length === Object.keys(PALETTE_VARS).length ? (palette as Palette) : null;
}

function isNight(): boolean {
	return document.documentElement.classList.contains("dark");
}

function Spinner() {
	return (
		<span className="inline-block size-4 animate-spin rounded-full border border-current border-b-2 text-muted-foreground" />
	);
}

export function DeclareWidget({
	source,
	mode,
	incomplete,
}: {
	source: string;
	mode: PracticeWidget | "declare";
	incomplete: boolean;
}) {
	const sendReply = useContext(SendReply);
	const [url, setUrl] = useState<string | null>(null);
	const [stored, setStored] = useState(source);
	const [error, setError] = useState<string | null>(null);
	const [attempt, setAttempt] = useState(0);
	const [ready, setReady] = useState(false);
	const [contentH, setContentH] = useState<number | null>(null);
	const [asked, setAsked] = useState(false);
	const wrapRef = useRef<HTMLDivElement>(null);
	const frameRef = useRef<HTMLIFrameElement>(null);
	const practice = mode === "declare" ? null : mode;

	const provide = (name: string, value: unknown) =>
		frameRef.current?.contentWindow?.postMessage({ type: "declare-provide", name, value }, "*");

	const src = useMemo(() => {
		if (url === null || typeof window === "undefined") return null;
		const params = new URLSearchParams(practice ? { d: url, k: practice } : { w: url });
		params.set("night", isNight() ? "1" : "0");
		const palette = wrapRef.current ? readPalette(wrapRef.current) : null;
		if (palette) params.set("p", JSON.stringify(palette));
		return `/declare/host.html?${params}`;
	}, [url, practice]);

	useEffect(() => {
		if (!ready) return;
		const root = document.documentElement;
		let last = "";
		const sync = () => {
			const palette = wrapRef.current ? readPalette(wrapRef.current) : null;
			const key = JSON.stringify([palette, isNight()]);
			if (key === last) return;
			last = key;
			if (palette) provide("palette", palette);
			provide("night", isNight());
		};
		sync();
		const observer = new MutationObserver(sync);
		observer.observe(root, { attributes: true, attributeFilter: ["class", "style", "data-palette"] });
		return () => observer.disconnect();
	}, [ready]);

	useEffect(() => {
		const onMessage = (e: MessageEvent) => {
			if (e.source !== frameRef.current?.contentWindow) return;
			const data = e.data as { type?: string; h?: number; topic?: string; payload?: unknown } | null;
			if (data?.type === "declare-ready") setReady(true);
			if (data?.type === "declare-size" && typeof data.h === "number" && data.h > 0) {
				setContentH(Math.min(Math.max(Math.ceil(data.h) + BOTTOM_ROOM, MIN_HEIGHT), MAX_HEIGHT));
			}
			if (data?.type === "declare-post" && data.topic === "ask" && practice && sendReply && !asked) {
				const text = practiceReport(practice, stored, data.payload);
				if (!text) return;
				sendReply(text);
				setAsked(true);
				provide("asked", true);
			}
		};
		window.addEventListener("message", onMessage);
		return () => window.removeEventListener("message", onMessage);
	}, [practice, stored, sendReply, asked]);

	useEffect(() => {
		if (incomplete) return;
		let cancelled = false;
		setUrl(null);
		setError(null);
		setReady(false);
		fetch(practice ? `/api/declare-widget?kind=${practice}` : "/api/declare-widget", {
			method: "POST",
			headers: { "content-type": "text/plain" },
			body: source,
		})
			.then(async (res) => {
				if (!res.ok) throw new Error(`the widget store answered ${res.status}`);
				const body = (await res.json()) as { url?: string; source?: string };
				if (!body.url) throw new Error("the widget store returned no url");
				if (cancelled) return;
				setStored(body.source ?? source);
				setUrl(body.url);
			})
			.catch((e) => {
				if (!cancelled) setError(e instanceof Error ? e.message : String(e));
			});
		return () => {
			cancelled = true;
		};
	}, [source, practice, incomplete, attempt]);

	if (error !== null) {
		return (
			<div className="my-4 rounded-xl border border-border bg-card p-4" data-testid="md-declare-error">
				<p className="font-ui text-sm font-semibold text-foreground">
					{practice ? "The drill did not load" : "The widget did not load"}
				</p>
				<p className="mt-1 text-sm text-ink-3">{error}</p>
				<button type="button" className={cn(SECONDARY, SMALL, "mt-3")} onClick={() => setAttempt((a) => a + 1)}>
					Try again
				</button>
			</div>
		);
	}
	return (
		<div
			ref={wrapRef}
			data-testid="md-declare"
			data-declare-ready={ready ? "true" : undefined}
			data-no-word-lookup="true"
			className="relative my-4 select-none"
		>
			{src !== null && !incomplete && (
				<iframe
					ref={frameRef}
					title={practice ? "Practice drill" : "Interactive widget"}
					src={src}
					// allow-scripts alone gives the frame an opaque origin: no reach into this page's DOM or storage.
					sandbox="allow-scripts"
					loading="lazy"
					style={{ height: contentH ?? (practice ? 300 : 328) }}
					className={cn(
						"block w-full rounded-xl border border-border bg-card transition-[height] duration-200 ease-out motion-reduce:transition-none",
						!ready && "invisible",
					)}
				/>
			)}
			{(!ready || src === null || incomplete) && (
				<div
					className={cn(
						"flex items-center justify-center rounded-xl border border-border bg-card",
						src !== null && !incomplete && "absolute inset-0",
					)}
					style={src === null || incomplete ? { height: practice ? 300 : 328 } : undefined}
					aria-busy="true"
				>
					<Spinner />
				</div>
			)}
		</div>
	);
}
