"use client";

import { useEffect, useState } from "react";
import { AlarmClockIcon, MoonIcon, PlayIcon, XIcon } from "lucide-react";
import { alarmClockString, formatAlarmCountdown, nextAlarmOccurrence, type WakeAlarm } from "@/src/core";
import { CapLabel } from "@/components/ui/cap-label";
import { unlockAlarmAudio } from "./alarm-audio.ts";
import { setBedsideKeepAwake, triggerWakeAlarm } from "./alarm-bus.ts";

interface WakeLockSentinelLike {
	released: boolean;
	release: () => Promise<void>;
}

interface NavigatorWithWakeLock {
	wakeLock?: {
		request: (type: "screen") => Promise<WakeLockSentinelLike>;
	};
}

export function BedsideClock({ alarms, onExit }: { alarms: readonly WakeAlarm[]; onExit: () => void }) {
	const [now, setNow] = useState(() => new Date());
	const [wakeLockState, setWakeLockState] = useState<"active" | "unsupported" | "blocked">("unsupported");

	useEffect(() => {
		const timer = setInterval(() => setNow(new Date()), 1000);
		return () => clearInterval(timer);
	}, []);

	useEffect(() => {
		let cancelled = false;
		let sentinel: WakeLockSentinelLike | null = null;

		setBedsideKeepAwake(true);
		void unlockAlarmAudio();

		const requestLock = async () => {
			const wakeLock = (navigator as unknown as NavigatorWithWakeLock).wakeLock;
			if (!wakeLock) {
				if (!cancelled) setWakeLockState("unsupported");
				return;
			}
			try {
				sentinel = await wakeLock.request("screen");
				if (!cancelled) setWakeLockState("active");
			} catch {
				if (!cancelled) setWakeLockState("blocked");
			}
		};

		void requestLock();

		// Browsers release Screen Wake Lock automatically when a tab loses visibility.
		const onVisibilityChange = () => {
			if (document.visibilityState === "visible" && (!sentinel || sentinel.released)) {
				void requestLock();
			}
		};
		document.addEventListener("visibilitychange", onVisibilityChange);

		return () => {
			cancelled = true;
			document.removeEventListener("visibilitychange", onVisibilityChange);
			setBedsideKeepAwake(false);
			if (sentinel && !sentinel.released) {
				void sentinel.release().catch(() => {});
			}
		};
	}, []);

	const next = nextAlarmOccurrence(alarms, now);
	const clock = alarmClockString(now);

	return (
		<div
			data-testid="bedside-clock"
			className="fixed inset-0 z-[80] flex flex-col justify-between bg-[#0b0d0f] px-6 py-8 text-[#e4e6ea]"
		>
			<div className="mx-auto flex w-full max-w-[560px] items-center justify-between gap-3 text-xs text-[#989fa8]">
				<span className="inline-flex items-center gap-1.5">
					<MoonIcon className="size-3.5" aria-hidden="true" />
					<CapLabel>Bedside mode</CapLabel>
				</span>
				<span data-testid="bedside-wakelock-status">
					{wakeLockState === "active"
						? "Screen kept awake"
						: wakeLockState === "blocked"
							? "Keep screen unlocked for alarm"
							: "Keep this screen open overnight"}
				</span>
			</div>

			<div className="mx-auto flex w-full max-w-[560px] flex-col items-center text-center">
				<p
					className="text-[76px] leading-none font-semibold tracking-tight tabular-nums text-[#eef0f3] sm:text-[112px]"
					data-testid="bedside-time"
				>
					{clock}
				</p>

				{next ? (
					<div className="mt-6 flex flex-col items-center gap-1.5">
						<div className="inline-flex items-center gap-2 rounded-full border border-[#262a30] bg-[#14171b] px-4 py-1.5 text-sm font-medium text-[#e4e6ea]">
							<AlarmClockIcon className="size-4 text-[#4db8b3]" aria-hidden="true" />
							<CapLabel className="tabular-nums">
								{next.alarm.time} · {formatAlarmCountdown(next.minutesUntil)}
							</CapLabel>
						</div>
						<p className="text-xs text-[#989fa8]">
							{next.alarm.label ? `${next.alarm.label} · ` : ""}
							{next.alarm.requiredCorrect} right reps to turn off
						</p>
					</div>
				) : (
					<p className="mt-6 text-sm text-[#989fa8]">No alarm armed right now.</p>
				)}
			</div>

			<div className="mx-auto flex w-full max-w-[560px] items-center justify-between gap-3">
				{next ? (
					<button
						type="button"
						onClick={() => {
							void unlockAlarmAudio();
							triggerWakeAlarm(next.alarm, { testMode: true });
						}}
						className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#262a30] bg-[#14171b] px-4 py-2 text-xs font-medium text-[#c8cdd4] transition-colors hover:bg-[#1c2026]"
					>
						<PlayIcon className="size-3.5" aria-hidden="true" />
						<CapLabel>Test alarm</CapLabel>
					</button>
				) : (
					<div />
				)}
				<button
					type="button"
					data-testid="bedside-exit"
					onClick={onExit}
					className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#262a30] bg-[#14171b] px-4 py-2 text-xs font-medium text-[#e4e6ea] transition-colors hover:bg-[#1c2026]"
				>
					<XIcon className="size-3.5" aria-hidden="true" />
					<CapLabel>Exit bedside</CapLabel>
				</button>
			</div>
		</div>
	);
}
