"use client";

import { useEffect, useRef } from "react";
import { createActiveClock, MIN_SEND_MS, type ActiveClock, type TimedActivity } from "@/src/core";

interface ActiveTime {
	finish(): number;
	restart(): void;
}

interface ActiveTimeOptions {
	start?: boolean;
	active?: boolean;
}

const ACTIONS = ["pointerdown", "pointerup", "keydown", "keyup", "wheel", "touchstart"] as const;

const visibleAndFocused = () => document.visibilityState === "visible" && document.hasFocus();

export function useActiveTime(
	activity: TimedActivity,
	mode: "interactive" | "passive",
	opts: ActiveTimeOptions = {},
): ActiveTime {
	const onStage = useRef(opts.active !== false);
	onStage.current = opts.active !== false;
	const clock = useRef<ActiveClock | null>(null);
	clock.current ??= createActiveClock(mode, { engaged: onStage.current });
	const stopped = useRef(opts.start === false);
	const kind = useRef(activity);
	kind.current = activity;
	const engaged = () => visibleAndFocused() && onStage.current;

	const api = useRef<ActiveTime>({
		finish() {
			const c = clock.current!;
			const ms = c.take();
			c.engage(false);
			stopped.current = true;
			return ms;
		},
		restart() {
			const c = clock.current!;
			c.reset();
			stopped.current = false;
			c.engage(engaged());
		},
	});

	const stage = opts.active !== false;
	useEffect(() => {
		if (mode === "passive" && !stopped.current) clock.current!.engage(visibleAndFocused() && stage);
	}, [mode, stage]);

	useEffect(() => {
		const c = clock.current!;
		const flush = () => {
			if (stopped.current) return;
			const ms = c.take();
			if (ms < MIN_SEND_MS) return;
			// keepalive lets the request outlive the page; same path as every other API call.
			void fetch("/api/progress/time", {
				method: "POST",
				keepalive: true,
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ activity: kind.current, ms, tz: new Date().getTimezoneOffset() }),
			}).catch(() => {});
		};
		const act = () => {
			if (!stopped.current) c.act();
		};
		const sync = () => {
			if (!stopped.current) c.engage(visibleAndFocused() && onStage.current);
		};
		if (mode === "interactive")
			for (const e of ACTIONS) window.addEventListener(e, act, { capture: true, passive: true });
		else {
			sync();
			document.addEventListener("visibilitychange", sync);
			window.addEventListener("focus", sync);
			window.addEventListener("blur", sync);
		}
		window.addEventListener("pagehide", flush);
		return () => {
			if (mode === "interactive") for (const e of ACTIONS) window.removeEventListener(e, act, { capture: true });
			else {
				document.removeEventListener("visibilitychange", sync);
				window.removeEventListener("focus", sync);
				window.removeEventListener("blur", sync);
			}
			window.removeEventListener("pagehide", flush);
			flush();
		};
	}, [mode]);

	return api.current;
}
