"use client";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
	ArrowLeftIcon,
	BookOpenIcon,
	CheckIcon,
	ExternalLinkIcon,
	LanguagesIcon,
	ListChecksIcon,
	LoaderCircleIcon,
	MoreHorizontalIcon,
	PlayIcon,
	RepeatIcon,
	Volume2Icon,
} from "lucide-react";
import { CapLabel } from "@/components/ui/cap-label";
import { cn } from "@/lib/utils";
import { PRIMARY, SECONDARY } from "@/components/ui/learn-buttons";
import { speak, useActiveLanguage } from "@/components/speech";
import {
	conciseGloss,
	coverageBand,
	coverageKind,
	formatClock,
	openOnLabel,
	LISTEN_FLOOR,
	type TargetLadderView,
	type VideoRecord,
	type WatchMode,
	captionLanguageName,
	languageName,
	type Lang,
} from "@/src/core";
import { ChannelLink } from "@/components/watch/channel-link";
import { useAddToRead } from "@/components/watch/read-import";
import { StudySections, useStudySections } from "@/components/watch/sections";
import { GetReady, useVideoPrep } from "@/components/watch/get-ready";
import { TargetLadder } from "@/components/target-ladder";
import { videoUrl } from "@/src/core";
import { MenuShell, COLUMN } from "./watch-shared";

export type RegenKind = "regenerate" | "translate";

export function Preview({
	video,
	mode,
	watched,
	canFind,
	initialLadder,
	onShelf,
	onStart,
	onSample,
	onRegenerate,
	onTranslate,
	onVideo,
	regenerating,
	regenError,
	translateInto,
}: {
	video: VideoRecord;
	mode: WatchMode;
	watched: boolean;
	canFind: boolean;
	initialLadder?: TargetLadderView | null;
	translateInto: Lang;
	onShelf: () => void;
	onStart: (mode: WatchMode) => void;
	onSample: (day: 1 | 5) => void;
	onRegenerate: () => void;
	onTranslate: () => void;
	onVideo: (video: VideoRecord) => void;
	regenerating: { kind: RegenKind; step: string } | null;
	regenError?: { kind: RegenKind; message: string };
}) {
	const lang = useActiveLanguage();
	const readIn = useAddToRead();
	const readBusy = readIn.busyId === video.id;
	const prep = useVideoPrep(video.id);
	const canShowSections = video.source.trackLang === video.lang;
	const sections = useStudySections(video.id, canShowSections);
	const [sectionsRequested, setSectionsRequested] = useState(false);
	const [marking, setMarking] = useState<string | null>(null);
	const [marked, setMarked] = useState<string[]>([]);

	useEffect(() => {
		setSectionsRequested(false);
		setMarked([]);
	}, [video.id]);

	const markKnown = async (word: { slug?: string; lemma: string }) => {
		if (!word.slug) return;
		setMarking(word.slug);
		try {
			const response = await fetch("/api/words/known", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ slug: word.slug, known: true }),
			});
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			const refreshed = await fetch(`/api/watch?id=${encodeURIComponent(video.id)}`);
			if (refreshed.ok) onVideo((await refreshed.json()) as VideoRecord);
			setMarked((previous) => [...previous, word.lemma]);
		} catch {
		} finally {
			setMarking(null);
		}
	};

	const band = coverageBand(video.coverage);
	const pct = Math.round(video.coverage * 100);
	const kind = coverageKind({
		lang: video.lang,
		trackLang: video.source.trackLang,
		estimated: video.coverageEstimated,
	});
	const tone = band.band === "comfortable" || band.band === "stretch" ? "text-teal-2" : "text-miss";
	const prepLead = kind !== "none" && (band.band === "hard" || band.band === "too-hard") && !prep.record && canFind;
	const wordsLead = kind !== "none" && band.band === "too-hard" && !canFind && video.preTeach.length > 0;
	const sectionsVisible = watched || !!sections.record || sectionsRequested;

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (
				event.key === "Enter" &&
				!(event.target instanceof HTMLButtonElement) &&
				!(event.target instanceof HTMLAnchorElement) &&
				!(event.target instanceof HTMLInputElement) &&
				!(event.target instanceof HTMLTextAreaElement) &&
				!document.querySelector("[role=menu]") &&
				!document.querySelector("[data-lanna-menu]")
			) {
				event.preventDefault();
				onStart(mode);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [onStart, mode]);

	const openSectionsFromMenu = () => {
		setSectionsRequested(true);
		if (!sections.record && !sections.busy && canFind) void sections.find(false);
	};

	return (
		<>
			<div className="lanna-drag lanna-wco-gutter shrink-0 select-none">
				<div className={cn(COLUMN, "flex h-14 items-center justify-between pt-1")}>
					<button
						type="button"
						onClick={onShelf}
						aria-label="Back to your videos"
						className="lanna-no-drag -ml-2 inline-flex h-9 items-center gap-1.5 rounded-lg px-2 font-ui text-sm font-[550] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground pointer-coarse:h-11"
						data-testid="watch-leave"
					>
						<ArrowLeftIcon className="size-4" strokeWidth={1.8} />
						<CapLabel>Media</CapLabel>
					</button>
					<PreviewActionsMenu
						video={video}
						canFind={canFind}
						readBusy={readBusy}
						regenerating={regenerating}
						showSectionsAction={canShowSections && !sectionsVisible}
						onAddToRead={() => readIn.add(video.id)}
						onShowSections={openSectionsFromMenu}
						onRegenerate={onRegenerate}
					/>
				</div>
			</div>

			<div className="flex flex-1 flex-col overflow-y-auto pb-12 pt-2">
				<div className={cn(COLUMN, "lanna-rise")} data-testid="watch-preview">
					<p className="font-ui text-[13px] font-[500] text-ink-3">
						{video.channel && (
							<>
								<ChannelLink id={video.channelId} name={video.channel} />
								{" · "}
							</>
						)}
						{formatClock(video.durationSec)}
						{video.fragment
							? ` (${formatClock(video.fragment.startSec)}–${formatClock(video.fragment.endSec)} of ${formatClock(video.fragment.ofSec)})`
							: ""}
						{" · "}
						{video.segments.length} {video.segments.length === 1 ? "line" : "lines"}
						{video.source.trackLang !== video.lang ? ` · ${captionLanguageName(video.source.trackLang)} captions` : ""}
					</p>

					<h1
						className="mt-1.5 font-ui text-2xl font-[600] leading-[1.2] tracking-[-0.015em] text-foreground sm:text-[28px]"
						lang={video.lang}
					>
						{video.title}
					</h1>

					<div className="mt-5 rounded-xl border bg-card px-5 py-4" data-testid="watch-coverage">
						<div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
							<div className="flex min-w-0 items-center gap-3.5">
								{kind !== "none" && <Ring value={video.coverage} floor={LISTEN_FLOOR} tone={tone} />}
								<div className="min-w-0">
									<p
										className={cn(
											"font-ui text-lg font-[600] leading-tight",
											kind === "none" ? "text-foreground" : tone,
										)}
									>
										{kind === "none" ? `${captionLanguageName(video.source.trackLang)} captions` : band.title}
									</p>
									<p className="mt-0.5 font-prose text-sm text-muted-foreground">
										{kind === "none"
											? "Not matched to your words"
											: `${kind === "estimated" ? "About " : ""}${pct}% known · ${video.unknownCount} new ${video.unknownCount === 1 ? "word" : "words"}`}
									</p>
								</div>
							</div>

							<div className="flex shrink-0 flex-wrap items-center gap-2">
								{prepLead || wordsLead ? (
									<>
										{wordsLead ? (
											<a href="#watch-key-words" className={cn(PRIMARY, "h-10 px-4")}>
												Review key words
											</a>
										) : (
											<button
												type="button"
												disabled={prep.busy || !canFind}
												onClick={() => void prep.make(false)}
												className={cn(PRIMARY, "h-10 px-4")}
												data-testid="watch-prep-make"
											>
												{prep.busy && <LoaderCircleIcon className="size-4 animate-spin" />}
												<CapLabel>{prep.busy ? "Getting ready…" : "Get ready"}</CapLabel>
											</button>
										)}
										<button
											type="button"
											onClick={() => onStart(mode)}
											className={cn(SECONDARY, "h-10 px-4")}
											data-testid="watch-start"
										>
											<PlayIcon className="size-3.5 translate-x-[0.5px] fill-current" />
											<CapLabel>Watch</CapLabel>
										</button>
									</>
								) : (
									<>
										<button
											type="button"
											onClick={() => onStart(mode)}
											className={cn(PRIMARY, "h-10 px-4")}
											data-testid="watch-start"
										>
											<PlayIcon className="size-3.5 translate-x-[0.5px] fill-current" />
											<CapLabel>Watch</CapLabel>
											<kbd className="hidden rounded border border-current/25 px-1.5 font-ui text-[11px] font-[600] opacity-80 pointer-fine:inline-flex">
												Enter
											</kbd>
										</button>
										{!prep.record && prep.record !== undefined && canFind && (
											<button
												type="button"
												disabled={prep.busy}
												onClick={() => void prep.make(false)}
												className={cn(SECONDARY, "h-10 px-4")}
												data-testid="watch-prep-make"
											>
												{prep.busy && <LoaderCircleIcon className="size-4 animate-spin" />}
												<CapLabel>{prep.busy ? "Getting ready…" : "Get ready"}</CapLabel>
											</button>
										)}
									</>
								)}
							</div>
						</div>
						{prep.error && (
							<p className="mt-3 font-prose text-sm text-miss" role="alert">
								{prep.error}
							</p>
						)}
					</div>

					<TranslationBanner
						video={video}
						translateInto={translateInto}
						canFind={canFind}
						regenerating={regenerating}
						regenError={regenError}
						onTranslate={onTranslate}
					/>

					{regenerating?.kind === "regenerate" && (
						<div
							className="mt-3.5 flex items-center gap-2.5 rounded-xl border bg-card px-4 py-3 font-prose text-sm text-muted-foreground"
							aria-live="polite"
							data-testid="watch-regenerate-step"
						>
							<LoaderCircleIcon className="size-4 shrink-0 animate-spin" />
							<span>{regenerating.step}</span>
						</div>
					)}
					{regenError?.kind === "regenerate" && (
						<p className="mt-3 font-prose text-sm text-miss" role="alert" data-testid="watch-regenerate-error">
							{regenError.message}
						</p>
					)}
					{readIn.error && (
						<p className="mt-3 font-prose text-sm text-miss" role="alert" data-testid="watch-add-to-read-error">
							{readIn.error}
						</p>
					)}

					{kind !== "none" && video.coverage < LISTEN_FLOOR && (
						<TargetLadder
							key={`${video.id}:${video.coverage}`}
							initial={initialLadder}
							kind="watch"
							targetId={video.id}
							onAction={(actionKind, _rung, baseline) => {
								if (actionKind === "watch-sample") return onSample(1);
								if (actionKind === "watch-flow" && baseline) return onSample(5);
								if (actionKind === "watch-prep") {
									document.getElementById("watch-prep")?.scrollIntoView({ behavior: "smooth", block: "start" });
								} else if (actionKind === "watch-sections") {
									flushSync(openSectionsFromMenu);
									document.getElementById("watch-sections")?.scrollIntoView({ behavior: "smooth", block: "start" });
								} else if (actionKind === "watch-step") {
									onStart("step");
								} else if (actionKind === "watch-flow") {
									onStart("flow");
								}
							}}
						/>
					)}

					<div id="watch-prep">
						<GetReady video={video} canFind={canFind} prep={prep} />
					</div>

					{video.preTeach.length > 0 && (
						<section id="watch-key-words" className="mt-7" data-testid="watch-preteach">
							<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
								<h2 className="font-ui text-sm font-[600] text-foreground">Key words</h2>
								<p className="font-prose text-[13px] text-ink-3" role="status">
									{marked.length ? `${marked.join(", ")} marked as known` : "Tick words you know"}
								</p>
							</div>
							<ul className="mt-2.5 divide-y divide-border/60 overflow-hidden rounded-xl border bg-card">
								{video.preTeach.map((word) => {
									const displayGloss = conciseGloss(word.gloss);
									return (
										<li
											key={word.slug ?? word.lemma}
											className={cn("flex items-center gap-3 px-3.5 py-2.5", marking === word.slug && "opacity-60")}
										>
											<button
												type="button"
												onClick={() => void speak(word.lemma).catch(() => {})}
												aria-label={`Play ${word.lemma}`}
												className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground pointer-coarse:size-10"
											>
												<Volume2Icon className="size-4" strokeWidth={1.6} />
											</button>
											<span className="min-w-0 flex-1">
												<span className="flex items-baseline gap-2.5">
													<span className="shrink-0 font-ui text-[15px] font-[600] text-foreground" lang={lang?.code}>
														{word.lemma}
													</span>
													<span className="truncate font-prose text-[15px] text-ink-2" title={word.gloss}>
														{displayGloss}
													</span>
												</span>
												{word.example && (
													<span
														className="mt-0.5 block truncate font-prose text-xs text-ink-3"
														lang={lang?.code}
														title={word.example}
													>
														{word.example}
													</span>
												)}
											</span>
											<span className="flex shrink-0 items-center gap-1.5">
												{word.count > 1 && (
													<span className="font-ui text-xs tabular-nums text-ink-3">{word.count}×</span>
												)}
												{word.slug && (
													<button
														type="button"
														disabled={marking !== null}
														onClick={() => void markKnown(word)}
														aria-label={`I know ${word.lemma}`}
														title="I know this"
														className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-teal-2 disabled:opacity-50 pointer-coarse:size-10"
														data-testid="watch-preteach-known"
													>
														{marking === word.slug ? (
															<LoaderCircleIcon className="size-4 animate-spin" />
														) : (
															<CheckIcon className="size-4" strokeWidth={2} />
														)}
													</button>
												)}
											</span>
										</li>
									);
								})}
							</ul>
						</section>
					)}

					{canShowSections && sectionsVisible && (
						<div id="watch-sections">
							<StudySections video={video} canFind={canFind} state={sections} />
						</div>
					)}
				</div>
			</div>
		</>
	);
}

export function TranslationBanner({
	video,
	translateInto,
	canFind,
	regenerating,
	regenError,
	onTranslate,
}: {
	video: Pick<VideoRecord, "translatedBy" | "translatedInto" | "untranslated" | "translationError">;
	translateInto: Lang;
	canFind: boolean;
	regenerating: { kind: RegenKind; step: string } | null;
	regenError?: { kind: RegenKind; message: string };
	onTranslate: () => void;
}) {
	const into = languageName(translateInto);
	const translationGap =
		video.translatedBy === "none"
			? "No translation yet"
			: (video.translatedInto ?? "en") !== translateInto
				? `Translated into ${languageName(video.translatedInto ?? "en")}, not ${into}`
				: video.untranslated
					? `${video.untranslated} ${video.untranslated === 1 ? "line has" : "lines have"} no translation`
					: null;
	const translating = regenerating?.kind === "translate";
	if (!translationGap && !translating && regenError?.kind !== "translate") return null;
	return (
		<div
			className="mt-3.5 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-5 py-3.5"
			aria-live="polite"
			data-testid="watch-translate"
		>
			<div className="min-w-0 flex-1 basis-56">
				<p className="font-ui text-sm font-[600] text-foreground">
					{translating ? `Translating into ${into}` : (translationGap ?? `Translate into ${into}`)}
				</p>
				{translating ? (
					<p className="mt-0.5 font-prose text-sm text-muted-foreground" data-testid="watch-translate-step">
						{regenerating.step}
					</p>
				) : regenError?.kind === "translate" || video.translationError ? (
					<p className="mt-0.5 font-prose text-sm text-miss" role="alert" data-testid="watch-translate-error">
						{regenError?.kind === "translate" ? regenError.message : video.translationError}
					</p>
				) : null}
			</div>
			<button
				type="button"
				onClick={onTranslate}
				disabled={!!regenerating || !canFind}
				aria-busy={translating}
				className={cn(SECONDARY, "h-9 px-3.5")}
				data-testid="watch-translate-button"
			>
				{translating ? (
					<LoaderCircleIcon className="size-4 animate-spin" />
				) : (
					<LanguagesIcon className="size-4" strokeWidth={1.6} />
				)}
				<CapLabel>{translating ? "Translating…" : "Translate"}</CapLabel>
			</button>
		</div>
	);
}

function PreviewActionsMenu({
	video,
	canFind,
	readBusy,
	regenerating,
	showSectionsAction,
	onAddToRead,
	onShowSections,
	onRegenerate,
}: {
	video: VideoRecord;
	canFind: boolean;
	readBusy: boolean;
	regenerating: { kind: RegenKind; step: string } | null;
	showSectionsAction: boolean;
	onAddToRead: () => void;
	onShowSections: () => void;
	onRegenerate: () => void;
}) {
	const [open, setOpen] = useState(false);
	const triggerRef = useRef<HTMLButtonElement>(null);

	useEffect(() => {
		if (!open) return;
		const closeOnOutsideClick = (event: PointerEvent) => {
			const target = event.target as HTMLElement | null;
			if (triggerRef.current?.contains(target) || target?.closest("[data-lanna-menu]")) return;
			setOpen(false);
		};
		const closeOnEscape = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.stopPropagation();
			setOpen(false);
		};
		document.addEventListener("pointerdown", closeOnOutsideClick);
		document.addEventListener("keydown", closeOnEscape, true);
		return () => {
			document.removeEventListener("pointerdown", closeOnOutsideClick);
			document.removeEventListener("keydown", closeOnEscape, true);
		};
	}, [open]);

	const itemClass =
		"flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left font-ui text-[13px] font-[550] text-foreground transition-colors hover:bg-well disabled:pointer-events-none disabled:opacity-50";

	return (
		<div className="relative">
			<button
				ref={triggerRef}
				type="button"
				onClick={() => setOpen((current) => !current)}
				aria-label="More video actions"
				aria-haspopup="menu"
				aria-expanded={open}
				className="lanna-no-drag -mr-1.5 inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground pointer-coarse:size-11"
				data-testid="watch-preview-menu-trigger"
			>
				<MoreHorizontalIcon className="size-5" strokeWidth={1.8} />
			</button>

			{open && (
				<MenuShell
					anchorRef={triggerRef}
					testid="watch-preview-menu"
					preferredSide="down"
					align="right"
					menuClass="flex w-52 flex-col gap-0.5 rounded-xl border border-border/80 bg-card p-1.5 shadow-raise-hi"
				>
					<div role="menu" aria-label="Video actions" className="flex flex-col gap-0.5">
						<button
							type="button"
							role="menuitem"
							disabled={readBusy}
							onClick={() => {
								setOpen(false);
								onAddToRead();
							}}
							className={itemClass}
							data-testid="watch-add-to-read"
						>
							<BookOpenIcon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.6} />
							<CapLabel>{readBusy ? "Adding…" : "Add to Read"}</CapLabel>
						</button>
						{showSectionsAction && (
							<button
								type="button"
								role="menuitem"
								disabled={!canFind}
								onClick={() => {
									setOpen(false);
									onShowSections();
								}}
								className={itemClass}
								data-testid="watch-menu-sections"
							>
								<ListChecksIcon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.6} />
								<CapLabel>Study sections</CapLabel>
							</button>
						)}
						<a
							role="menuitem"
							href={videoUrl(video.id, video.channel)}
							target="_blank"
							rel="noreferrer"
							onClick={() => setOpen(false)}
							className={itemClass}
							data-testid="watch-preview-youtube"
						>
							<ExternalLinkIcon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.6} />
							<CapLabel>{openOnLabel(video.id)}</CapLabel>
						</a>
						<div className="my-1 h-px bg-border/60" role="separator" />
						<button
							type="button"
							role="menuitem"
							disabled={!!regenerating || !canFind}
							onClick={() => {
								setOpen(false);
								onRegenerate();
							}}
							className={itemClass}
							data-testid="watch-regenerate"
						>
							{regenerating?.kind === "regenerate" ? (
								<LoaderCircleIcon className="size-4 shrink-0 animate-spin text-muted-foreground" />
							) : (
								<RepeatIcon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.6} />
							)}
							<CapLabel>{regenerating?.kind === "regenerate" ? "Regenerating…" : "Regenerate"}</CapLabel>
						</button>
					</div>
				</MenuShell>
			)}
		</div>
	);
}

function Ring({ value, floor, tone }: { value: number; floor: number; tone: string }) {
	const radius = 24;
	const circumference = 2 * Math.PI * radius;
	const angle = (proportion: number) => -90 + proportion * 360;
	const mark = (proportion: number, markRadius: number) => ({
		x: 32 + markRadius * Math.cos((angle(proportion) * Math.PI) / 180),
		y: 32 + markRadius * Math.sin((angle(proportion) * Math.PI) / 180),
	});
	const innerTick = mark(floor, radius - 3);
	const outerTick = mark(floor, radius + 3);
	return (
		<svg viewBox="0 0 64 64" className="size-14 shrink-0" aria-hidden="true">
			<circle cx="32" cy="32" r={radius} fill="none" stroke="currentColor" strokeWidth="5.5" className="text-well-2" />
			<circle
				cx="32"
				cy="32"
				r={radius}
				fill="none"
				stroke="currentColor"
				strokeWidth="5.5"
				strokeLinecap="round"
				className={tone}
				strokeDasharray={`${circumference * Math.max(0.01, value)} ${circumference}`}
				transform="rotate(-90 32 32)"
			/>
			<line
				x1={innerTick.x}
				y1={innerTick.y}
				x2={outerTick.x}
				y2={outerTick.y}
				stroke="currentColor"
				strokeWidth="2"
				strokeLinecap="round"
				className="text-ink-2"
			/>
			<text x="32" y="36" textAnchor="middle" className="fill-current font-ui text-[14px] font-[600] text-foreground">
				{Math.round(value * 100)}%
			</text>
		</svg>
	);
}
