"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
	AlarmClockIcon,
	MinusIcon,
	MoonIcon,
	PencilIcon,
	PlayIcon,
	PlusIcon,
	Trash2Icon,
	Volume2Icon,
} from "lucide-react";
import {
	ALARM_DISPLAY_DAYS,
	ALARM_TONES,
	ALL_ALARM_LANGUAGES,
	DEFAULT_ALARM_REQUIRED_CORRECT,
	DEFAULT_ALARM_SETTINGS,
	formatAlarmCountdown,
	formatAlarmDays,
	isValidTimeString,
	MAX_ALARM_REQUIRED_CORRECT,
	MAX_ALARMS,
	MAX_EMERGENCY_HOLD_SECONDS,
	MAX_IDLE_RERING_SECONDS,
	MIN_ALARM_REQUIRED_CORRECT,
	MIN_EMERGENCY_HOLD_SECONDS,
	MIN_IDLE_RERING_SECONDS,
	nextAlarmOccurrence,
	normalizeAlarmDays,
	normalizeTimeString,
	sanitizeAlarmSettings,
	shortDayLabel,
	type AlarmDay,
	type AlarmSettings,
	type AlarmToneId,
	type WakeAlarm,
} from "@/src/core";
import { cn } from "@/lib/utils";
import { SidebarToggle } from "@/components/sidebar";
import { TodayLink } from "@/components/today-link";
import { CapLabel } from "@/components/ui/cap-label";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { Input } from "@/components/ui/input";
import { Toggle } from "@/components/settings/controls";
import { notifySettingsSaved } from "@/components/settings-signal";
import { CountryFlag } from "@/components/ui/country-flag";
import { previewAlarmTone, unlockAlarmAudio } from "./alarm-audio.ts";
import { publishAlarmSettings, syncDesktopKeepAwake, triggerWakeAlarm } from "./alarm-bus.ts";
import { BedsideClock } from "./bedside-clock.tsx";

const TONE_LABELS: Record<AlarmToneId, string> = {
	bright: "Morning chime",
	bell: "Classic bell",
	pulse: "Urgent pulse",
	custom: "Custom audio file",
};

interface ProfileOption {
	id: string;
	english: string;
	endonym: string;
}

interface AlarmDraft {
	id: string | null;
	time: string;
	label: string;
	days: AlarmDay[];
	requiredCorrect: number;
	tone: AlarmToneId;
	gradualRamp: boolean;
	languageId: string;
}

function emptyDraft(): AlarmDraft {
	return {
		id: null,
		time: "07:00",
		label: "",
		days: [],
		requiredCorrect: DEFAULT_ALARM_REQUIRED_CORRECT,
		tone: "bright",
		gradualRamp: true,
		languageId: "",
	};
}

function draftFromAlarm(alarm: WakeAlarm): AlarmDraft {
	return {
		id: alarm.id,
		time: alarm.time,
		label: alarm.label ?? "",
		days: [...alarm.days],
		requiredCorrect: alarm.requiredCorrect,
		tone: alarm.tone,
		gradualRamp: alarm.gradualRamp,
		languageId: alarm.languageId ?? "",
	};
}

export function AlarmPage() {
	const [settings, setSettings] = useState<AlarmSettings>(DEFAULT_ALARM_SETTINGS);
	const [profiles, setProfiles] = useState<ProfileOption[]>([]);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [now, setNow] = useState(() => new Date());

	const [editing, setEditing] = useState<AlarmDraft | null>(null);
	const [draftError, setDraftError] = useState<string | null>(null);
	const [bedsideOpen, setBedsideOpen] = useState(false);

	useEffect(() => {
		const timer = setInterval(() => setNow(new Date()), 30_000);
		return () => clearInterval(timer);
	}, []);

	useEffect(() => {
		let cancelled = false;
		Promise.all([
			fetch("/api/settings", { cache: "no-store" }).then((response) => (response.ok ? response.json() : null)),
			fetch("/api/profile", { cache: "no-store" }).then((response) => (response.ok ? response.json() : null)),
		])
			.then(([settingsPayload, profilePayload]) => {
				if (cancelled) return;
				const parsed = sanitizeAlarmSettings(settingsPayload?.settings?.alarm);
				setSettings(parsed);
				publishAlarmSettings(parsed);
				syncDesktopKeepAwake();
				if (Array.isArray(profilePayload?.profiles)) {
					setProfiles(profilePayload.profiles as ProfileOption[]);
				}
			})
			.catch(() => {
				if (!cancelled) setError("Could not load alarm settings.");
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, []);

	const persistSettings = useCallback(async (next: AlarmSettings) => {
		setSaving(true);
		setError(null);
		setSettings(next);
		publishAlarmSettings(next);
		syncDesktopKeepAwake();
		try {
			const response = await fetch("/api/settings/alarm", {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(next),
			});
			if (!response.ok) {
				const body = (await response.json().catch(() => null)) as { error?: string } | null;
				throw new Error(body?.error || "Could not save alarm settings");
			}
			notifySettingsSaved("alarm");
		} catch (saveError) {
			setError(saveError instanceof Error ? saveError.message : "Could not save alarm settings");
		} finally {
			setSaving(false);
		}
	}, []);

	const nextAlarm = useMemo(() => nextAlarmOccurrence(settings.alarms, now), [settings.alarms, now]);
	const profileById = useMemo(() => new Map(profiles.map((profile) => [profile.id, profile])), [profiles]);

	const handleToggleAlarm = (alarmId: string, enabled: boolean) => {
		const nextAlarms = settings.alarms.map((alarm) => (alarm.id === alarmId ? { ...alarm, enabled } : alarm));
		void persistSettings({ ...settings, alarms: nextAlarms });
	};

	const handleDeleteAlarm = (alarmId: string) => {
		const nextAlarms = settings.alarms.filter((alarm) => alarm.id !== alarmId);
		if (editing?.id === alarmId) setEditing(null);
		void persistSettings({ ...settings, alarms: nextAlarms });
	};

	const handleSaveDraft = (event: React.FormEvent) => {
		event.preventDefault();
		if (!editing) return;
		setDraftError(null);
		if (!isValidTimeString(editing.time)) {
			setDraftError("Enter a valid 24-hour time (HH:MM).");
			return;
		}
		const existing = editing.id ? settings.alarms.find((alarm) => alarm.id === editing.id) : null;
		const nextAlarmItem: WakeAlarm = {
			id: existing?.id ?? `alarm-${Date.now()}`,
			time: normalizeTimeString(editing.time),
			enabled: existing ? existing.enabled : true,
			days: normalizeAlarmDays(editing.days),
			...(editing.label.trim() ? { label: editing.label.trim().slice(0, 60) } : {}),
			requiredCorrect: editing.requiredCorrect,
			tone: editing.tone,
			gradualRamp: editing.gradualRamp,
			...(editing.languageId ? { languageId: editing.languageId } : {}),
		};
		const nextAlarms = existing
			? settings.alarms.map((alarm) => (alarm.id === existing.id ? nextAlarmItem : alarm))
			: [...settings.alarms, nextAlarmItem];
		nextAlarms.sort((left, right) => left.time.localeCompare(right.time));
		setEditing(null);
		void persistSettings({ ...settings, alarms: nextAlarms });
	};

	const handleTestAlarm = (alarm: WakeAlarm) => {
		void unlockAlarmAudio();
		triggerWakeAlarm(alarm, { testMode: true });
	};

	const handleEnterBedside = () => {
		void unlockAlarmAudio();
		setBedsideOpen(true);
	};

	const languageOptions = useMemo(
		() => [
			{ value: "", label: "Active language" },
			{ value: ALL_ALARM_LANGUAGES, label: "All languages" },
			...profiles.map((profile) => ({ value: profile.id, label: `${profile.endonym} (${profile.english})` })),
		],
		[profiles],
	);

	return (
		<div className="relative min-h-dvh bg-background" data-testid="alarm-page">
			<div className="lanna-drag absolute inset-x-0 top-0 h-13" aria-hidden="true" />
			<header className="sticky top-0 z-10 flex items-center gap-2 bg-background px-3 py-2">
				<SidebarToggle />
			</header>
			<div className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-5 pt-2 pb-16">
				<div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
					<div>
						<TodayLink />
						<h1 className="mt-3 text-[34px] leading-[1.15] font-semibold tracking-[-0.028em] text-foreground">
							Wake-up alarm
						</h1>
						<p className="mt-1 text-sm text-ink-3" data-testid="alarm-next-summary">
							{nextAlarm
								? `Next alarm at ${nextAlarm.alarm.time} (${formatAlarmCountdown(nextAlarm.minutesUntil)})`
								: "Stays on until you finish a short retrieval drill."}
						</p>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						<button
							type="button"
							onClick={handleEnterBedside}
							data-testid="alarm-bedside-open"
							className="q-btn sec !h-10 !px-3.5"
						>
							<MoonIcon className="size-4" aria-hidden="true" />
							<CapLabel>Bedside mode</CapLabel>
						</button>
						{settings.alarms.length < MAX_ALARMS && !editing && (
							<button
								type="button"
								onClick={() => {
									setDraftError(null);
									setEditing(emptyDraft());
								}}
								data-testid="alarm-add-button"
								className="q-btn primary !h-10 !px-4"
							>
								<PlusIcon className="size-4" aria-hidden="true" />
								<CapLabel>Add alarm</CapLabel>
							</button>
						)}
					</div>
				</div>

				{error && (
					<p role="alert" className="rounded-xl bg-miss-soft px-4 py-3 text-sm text-foreground">
						{error}
					</p>
				)}

				{editing && (
					<form
						onSubmit={handleSaveDraft}
						data-testid="alarm-editor"
						className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5"
					>
						<h2 className="text-base font-semibold text-foreground">
							{editing.id ? "Edit alarm" : "New wake-up alarm"}
						</h2>

						<div className="grid gap-4 sm:grid-cols-2">
							<div className="flex flex-col gap-1.5">
								<label htmlFor="alarm-time-input" className="text-xs font-medium text-ink-2">
									Wake-up time
								</label>
								<input
									id="alarm-time-input"
									type="time"
									value={editing.time}
									onChange={(event) => setEditing({ ...editing, time: event.target.value })}
									data-testid="alarm-time-input"
									className="q-field min-h-11 font-mono text-base tabular-nums text-foreground"
								/>
							</div>

							<div className="flex flex-col gap-1.5">
								<label htmlFor="alarm-label-input" className="text-xs font-medium text-ink-2">
									Label (optional)
								</label>
								<Input
									id="alarm-label-input"
									type="text"
									value={editing.label}
									onChange={(event) => setEditing({ ...editing, label: event.target.value })}
									placeholder="Morning Slovak"
									maxLength={60}
									data-testid="alarm-label-input"
									className="min-h-11"
								/>
							</div>
						</div>

						<div className="flex flex-col gap-2">
							<span className="text-xs font-medium text-ink-2">Repeat ({formatAlarmDays(editing.days)})</span>
							<div className="flex flex-wrap gap-1.5" role="group" aria-label="Repeat days">
								{ALARM_DISPLAY_DAYS.map((day) => {
									const selected = editing.days.includes(day);
									return (
										<button
											key={day}
											type="button"
											aria-pressed={selected}
											data-testid={`alarm-day-${day}`}
											onClick={() => {
												const nextDays = selected
													? editing.days.filter((entry) => entry !== day)
													: [...editing.days, day];
												setEditing({ ...editing, days: normalizeAlarmDays(nextDays) });
											}}
											className={cn(
												"flex h-10 min-w-11 items-center justify-center rounded-lg border px-2.5 text-xs font-medium transition-colors",
												selected
													? "border-teal bg-teal-wash text-teal-2"
													: "border-border bg-well text-ink-2 hover:text-foreground",
											)}
										>
											{shortDayLabel(day)}
										</button>
									);
								})}
							</div>
							<p className="text-xs text-ink-3">Leave none selected to ring every day.</p>
						</div>

						<div className="grid gap-4 sm:grid-cols-2">
							<div className="flex flex-col gap-1.5">
								<span className="text-xs font-medium text-ink-2">Right reps to turn off</span>
								<div className="flex items-center gap-2">
									<button
										type="button"
										aria-label="Fewer reps"
										disabled={editing.requiredCorrect <= MIN_ALARM_REQUIRED_CORRECT}
										onClick={() =>
											setEditing({
												...editing,
												requiredCorrect: Math.max(MIN_ALARM_REQUIRED_CORRECT, editing.requiredCorrect - 1),
											})
										}
										className="q-btn sec !h-10 !w-10 !p-0"
									>
										<MinusIcon className="size-4" aria-hidden="true" />
									</button>
									<span
										className="min-w-16 text-center text-sm font-semibold tabular-nums text-foreground"
										data-testid="alarm-reps-value"
									>
										{editing.requiredCorrect} reps
									</span>
									<button
										type="button"
										aria-label="More reps"
										disabled={editing.requiredCorrect >= MAX_ALARM_REQUIRED_CORRECT}
										onClick={() =>
											setEditing({
												...editing,
												requiredCorrect: Math.min(MAX_ALARM_REQUIRED_CORRECT, editing.requiredCorrect + 1),
											})
										}
										className="q-btn sec !h-10 !w-10 !p-0"
									>
										<PlusIcon className="size-4" aria-hidden="true" />
									</button>
								</div>
							</div>

							<div className="flex flex-col gap-1.5">
								<span className="text-xs font-medium text-ink-2">Language</span>
								<ChoiceMenu
									ariaLabel="Alarm language"
									value={editing.languageId}
									options={languageOptions}
									onChange={(languageId) => setEditing({ ...editing, languageId })}
									compact
									className="w-full"
								/>
							</div>
						</div>

						<div className="grid gap-4 sm:grid-cols-2">
							<div className="flex flex-col gap-1.5">
								<span className="text-xs font-medium text-ink-2">Alarm tone</span>
								<div className="flex items-center gap-2">
									<ChoiceMenu
										ariaLabel="Alarm tone"
										value={editing.tone}
										options={ALARM_TONES.map((tone) => ({ value: tone, label: TONE_LABELS[tone] }))}
										onChange={(tone) => setEditing({ ...editing, tone: tone as AlarmToneId })}
										compact
										className="flex-1"
									/>
									<button
										type="button"
										onClick={() => void previewAlarmTone(editing.tone)}
										aria-label="Preview tone"
										title="Preview tone"
										className="q-btn sec !h-9 !w-9 shrink-0 !p-0"
									>
										<Volume2Icon className="size-4" aria-hidden="true" />
									</button>
								</div>
							</div>

							<div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-well px-3.5 py-2.5">
								<div>
									<span className="block text-xs font-medium text-foreground">Gradual volume ramp</span>
									<span className="block text-xs text-ink-3">Fade in over 30 seconds</span>
								</div>
								<Toggle
									label="Gradual volume ramp"
									checked={editing.gradualRamp}
									onChange={(gradualRamp) => setEditing({ ...editing, gradualRamp })}
								/>
							</div>
						</div>

						{draftError && <p className="text-xs text-miss">{draftError}</p>}

						<div className="flex items-center justify-end gap-2 border-t border-border pt-4">
							<button type="button" onClick={() => setEditing(null)} className="q-btn sec !h-10 !px-4">
								<CapLabel>Cancel</CapLabel>
							</button>
							<button
								type="submit"
								disabled={saving}
								data-testid="alarm-save-button"
								className="q-btn primary !h-10 !px-4"
							>
								<CapLabel>{editing.id ? "Save alarm" : "Create alarm"}</CapLabel>
							</button>
						</div>
					</form>
				)}

				<section aria-label="Scheduled alarms" className="flex flex-col gap-3">
					{loading ? (
						<div className="rounded-2xl border border-border bg-card p-6 text-sm text-ink-3">Loading alarms…</div>
					) : settings.alarms.length === 0 ? (
						<div
							className="flex flex-col items-start gap-3 rounded-2xl border border-border bg-card p-6"
							data-testid="alarm-empty"
						>
							<div className="flex items-center gap-2 text-base font-semibold text-foreground">
								<AlarmClockIcon className="size-5 text-teal" aria-hidden="true" />
								<CapLabel>No wake-up alarms yet</CapLabel>
							</div>
							<p className="max-w-[54ch] text-sm leading-relaxed text-ink-2">
								Set a morning time and Lanna will ring until you type {DEFAULT_ALARM_REQUIRED_CORRECT} retrieval reps
								from your Review and Blitz deck. Every rep counts toward your daily goal.
							</p>
							{!editing && (
								<button
									type="button"
									onClick={() => {
										setDraftError(null);
										setEditing(emptyDraft());
									}}
									data-testid="alarm-empty-add"
									className="q-btn primary !h-10 !px-4"
								>
									<PlusIcon className="size-4" aria-hidden="true" />
									<CapLabel>Set your first alarm</CapLabel>
								</button>
							)}
						</div>
					) : (
						<div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
							{settings.alarms.map((alarm) => {
								const profile = alarm.languageId ? profileById.get(alarm.languageId) : null;
								return (
									<div
										key={alarm.id}
										data-testid={`alarm-row-${alarm.id}`}
										className={cn(
											"flex flex-col gap-3 px-5 py-4 transition-opacity sm:flex-row sm:items-center sm:justify-between sm:gap-4",
											!alarm.enabled && "opacity-65",
										)}
									>
										<div className="min-w-0 flex-1">
											<div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
												<span className="text-[28px] leading-none font-semibold tracking-tight tabular-nums text-foreground">
													{alarm.time}
												</span>
												{alarm.label && (
													<span className="min-w-0 break-words text-sm font-medium text-ink-2">{alarm.label}</span>
												)}
											</div>
											<div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-3">
												<span>{formatAlarmDays(alarm.days)}</span>
												<span aria-hidden="true">·</span>
												<span className="tabular-nums">{alarm.requiredCorrect} right reps</span>
												<span aria-hidden="true">·</span>
												<span>{TONE_LABELS[alarm.tone]}</span>
												{alarm.languageId === ALL_ALARM_LANGUAGES ? (
													<>
														<span aria-hidden="true">·</span>
														<span>All languages</span>
													</>
												) : profile ? (
													<>
														<span aria-hidden="true">·</span>
														<span className="inline-flex items-center gap-1">
															<CountryFlag lang={profile.id} className="h-3 w-[18px] rounded-[2px]" />
															<CapLabel>{profile.english}</CapLabel>
														</span>
													</>
												) : null}
											</div>
										</div>

										<div className="flex items-center justify-between gap-2 sm:justify-end">
											<div className="flex items-center gap-1.5">
												<button
													type="button"
													onClick={() => handleTestAlarm(alarm)}
													data-testid={`alarm-test-${alarm.id}`}
													className="q-btn sec !h-9 !px-3 !text-xs"
												>
													<PlayIcon className="size-3.5" aria-hidden="true" />
													<CapLabel>Test now</CapLabel>
												</button>
												<button
													type="button"
													onClick={() => {
														setDraftError(null);
														setEditing(draftFromAlarm(alarm));
													}}
													aria-label={`Edit alarm ${alarm.time}`}
													className="q-btn ghost !h-9 !w-9 !p-0"
												>
													<PencilIcon className="size-4" aria-hidden="true" />
												</button>
												<button
													type="button"
													onClick={() => handleDeleteAlarm(alarm.id)}
													aria-label={`Delete alarm ${alarm.time}`}
													className="q-btn ghost !h-9 !w-9 !p-0 hover:!text-miss"
												>
													<Trash2Icon className="size-4" aria-hidden="true" />
												</button>
											</div>
											<Toggle
												label={`Enable alarm ${alarm.time}`}
												checked={alarm.enabled}
												onChange={(enabled) => handleToggleAlarm(alarm.id, enabled)}
												testid={`alarm-toggle-${alarm.id}`}
											/>
										</div>
									</div>
								);
							})}
						</div>
					)}
				</section>

				<section aria-label="Strictness" className="rounded-2xl border border-border bg-card px-5 py-4">
					<h2 className="text-sm font-semibold text-foreground">Strictness</h2>
					<div className="mt-3 divide-y divide-border">
						<div className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0">
							<div className="min-w-0 flex-1">
								<p className="text-sm font-medium text-foreground">Re-ring if you stop typing</p>
								<p className="text-xs text-ink-3">
									Sound pauses while you answer and starts again if you go idle for this long.
								</p>
							</div>
							<div className="flex items-center gap-2">
								<button
									type="button"
									aria-label="Shorter idle timer"
									disabled={settings.idleReRingSeconds <= MIN_IDLE_RERING_SECONDS}
									onClick={() =>
										void persistSettings({
											...settings,
											idleReRingSeconds: Math.max(MIN_IDLE_RERING_SECONDS, settings.idleReRingSeconds - 5),
										})
									}
									className="q-btn sec !h-9 !w-9 !p-0"
								>
									<MinusIcon className="size-3.5" aria-hidden="true" />
								</button>
								<span className="min-w-12 text-center text-sm font-medium tabular-nums text-foreground">
									{settings.idleReRingSeconds} s
								</span>
								<button
									type="button"
									aria-label="Longer idle timer"
									disabled={settings.idleReRingSeconds >= MAX_IDLE_RERING_SECONDS}
									onClick={() =>
										void persistSettings({
											...settings,
											idleReRingSeconds: Math.min(MAX_IDLE_RERING_SECONDS, settings.idleReRingSeconds + 5),
										})
									}
									className="q-btn sec !h-9 !w-9 !p-0"
								>
									<PlusIcon className="size-3.5" aria-hidden="true" />
								</button>
							</div>
						</div>

						<div className="flex flex-wrap items-center justify-between gap-3 py-3 last:pb-0">
							<div className="min-w-0 flex-1">
								<p className="text-sm font-medium text-foreground">Emergency stop hold</p>
								<p className="text-xs text-ink-3">
									No snooze or dismiss button. Hold Emergency stop continuously for this long to override.
								</p>
							</div>
							<div className="flex items-center gap-2">
								<button
									type="button"
									aria-label="Shorter emergency hold"
									disabled={settings.emergencyHoldSeconds <= MIN_EMERGENCY_HOLD_SECONDS}
									onClick={() =>
										void persistSettings({
											...settings,
											emergencyHoldSeconds: Math.max(MIN_EMERGENCY_HOLD_SECONDS, settings.emergencyHoldSeconds - 1),
										})
									}
									className="q-btn sec !h-9 !w-9 !p-0"
								>
									<MinusIcon className="size-3.5" aria-hidden="true" />
								</button>
								<span className="min-w-12 text-center text-sm font-medium tabular-nums text-foreground">
									{settings.emergencyHoldSeconds} s
								</span>
								<button
									type="button"
									aria-label="Longer emergency hold"
									disabled={settings.emergencyHoldSeconds >= MAX_EMERGENCY_HOLD_SECONDS}
									onClick={() =>
										void persistSettings({
											...settings,
											emergencyHoldSeconds: Math.min(MAX_EMERGENCY_HOLD_SECONDS, settings.emergencyHoldSeconds + 1),
										})
									}
									className="q-btn sec !h-9 !w-9 !p-0"
								>
									<PlusIcon className="size-3.5" aria-hidden="true" />
								</button>
							</div>
						</div>
					</div>
				</section>

				<p className="text-xs leading-relaxed text-ink-3">
					On a computer, leave Lanna open (even minimized) and it will raise the window when your alarm rings. On a
					phone or tablet, start Bedside mode before sleep so the browser does not suspend the tab overnight.
				</p>
			</div>

			{bedsideOpen && <BedsideClock alarms={settings.alarms} onExit={() => setBedsideOpen(false)} />}
		</div>
	);
}
