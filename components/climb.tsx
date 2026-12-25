"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDownIcon, MapIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { ExamRow, UnitRow } from "@/components/curriculum-path";
import { QCheck, QIcon } from "@/components/quiet/icon";
import { EmptyState } from "@/components/quiet/empty-state";
import { StepName } from "@/components/step-name";
import { ridgeY } from "@/components/trail";
import {
	chapterSteps,
	STAGES,
	type ArcFacts,
	type ArcStepState,
	type ChapterState,
	type CurriculumState,
	type ExamSummary,
	type Stage,
	type UnitState,
	type WeakSpotSummary,
} from "@/src/core";

type Mark = "done" | "next" | "ahead" | "locked";

const markOf = (ch: ChapterState, current: boolean): Mark =>
	ch.cleared ? "done" : current ? "next" : ch.open ? "ahead" : "locked";

function ChapterMark({ mark, label }: { mark: Mark; label: string | number }) {
	return (
		<span
			className={cn(
				"grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold",
				mark === "done" && "bg-teal text-[var(--q-on-teal)]",
				mark === "next" && "bg-teal-wash text-teal-2 shadow-[inset_0_0_0_1.5px_var(--q-teal)]",
				mark === "ahead" && "bg-card text-ink-2 shadow-[inset_0_0_0_1px_var(--q-line-2)]",
				mark === "locked" &&
					"text-ink-4 outline-dashed outline-[1.5px] -outline-offset-[1.5px] outline-[var(--q-dash)]",
			)}
			aria-hidden="true"
		>
			{mark === "done" ? <QCheck className="size-3" /> : label}
		</span>
	);
}

function StageStrip({ chapters, currentId }: { chapters: ChapterState[]; currentId: string }) {
	return (
		<div className="q-strip" style={{ height: 10, marginTop: 0 }} aria-hidden="true">
			{chapters.map((ch) => {
				const mark = markOf(ch, ch.id === currentId);
				return (
					<span
						key={ch.id}
						className={cn("q-seg", mark === "done" && "done", mark === "next" && "next", mark === "locked" && "locked")}
						style={{ flex: Math.max(1, ch.total) }}
					/>
				);
			})}
		</div>
	);
}

const VW = 312;
const ROW = 58;
const PAD_TOP = 56;
const PAD_BOTTOM = 20;
const R = 13;
const XL = 40;
const XR = VW - 40;
const nodeX = (i: number) => (i % 2 === 0 ? XL : XR);
const HALO = {
	paintOrder: "stroke" as const,
	stroke: "var(--q-card)",
	strokeWidth: 5,
	strokeLinejoin: "round" as const,
};

function ClimbMap({
	stage,
	chapters,
	currentId,
	summit,
}: {
	stage: Stage;
	chapters: ChapterState[];
	currentId: string;
	summit: string;
}) {
	const n = chapters.length;
	const H = PAD_TOP + 2 * R + Math.max(0, n - 1) * ROW + PAD_BOTTOM;
	const y = (i: number) => H - PAD_BOTTOM - R - i * ROW;
	const currentIndex = chapters.findIndex((c) => c.id === currentId);
	const reached = currentIndex >= 0 ? currentIndex : chapters.every((c) => c.cleared) ? n : 0;
	const summitX = nodeX(n);
	const summitY = y(n - 1) - ROW * 0.72;
	const trail = [...chapters.map((_, i) => [nodeX(i), y(i)] as const), [summitX, summitY] as const];
	const seg = (a: readonly [number, number], b: readonly [number, number]) => `M ${a[0]} ${a[1]} L ${b[0]} ${b[1]}`;
	const segs = (from: number, to: number) =>
		trail.slice(from, to).reduce<string[]>((acc, p, i, arr) => (i > 0 ? [...acc, seg(arr[i - 1]!, p)] : acc), []);
	const cur = currentIndex >= 0 ? chapters[currentIndex]! : undefined;
	const share = cur && cur.total > 0 ? Math.min(1, cur.doneCount / cur.total) : 0;
	const from = trail[Math.max(reached, 0)]!;
	const to = trail[Math.min(reached + 1, trail.length - 1)]!;
	const climber =
		cur && share > 0 && !cur.cleared
			? ([from[0] + (to[0] - from[0]) * share * 0.85, from[1] + (to[1] - from[1]) * share * 0.85] as const)
			: null;
	const doneSegs = segs(0, Math.min(reached + 1, trail.length));
	const aheadSegs = segs(Math.max(reached, 0), trail.length);
	const stageDone = n > 0 && chapters.every((c) => c.cleared);
	const ridge = Array.from({ length: 25 }, (_, k) => {
		const t = k / 24;
		const x = summitX > VW / 2 ? t : 1 - t;
		return `${(t * VW).toFixed(1)} ${(PAD_TOP * 0.4 + ridgeY(x) * (H * 0.46)).toFixed(1)}`;
	});
	const doneCount = chapters.filter((c) => c.cleared).length;
	const alt = `${stage.level} ${stage.title}: ${n} chapters, ${doneCount} finished. ${cur ? `You are on ${cur.title}, ${cur.doneCount} of ${cur.total} units done. ` : ""}At the top: ${summit}.`;
	return (
		<div className="q-card overflow-hidden px-1 pb-1 pt-2" data-testid={`climb-stage-${stage.id}`}>
			<svg
				viewBox={`0 0 ${VW} ${H}`}
				width="100%"
				style={{ aspectRatio: `${VW} / ${H}` }}
				className="block"
				role="img"
				aria-label={alt}
			>
				<path d={`M 0 ${H} L ${ridge.join(" L ")} L ${VW} ${H} Z`} fill="var(--q-well)" />
				<path
					d={`M ${ridge.join(" L ")}`}
					fill="none"
					stroke="var(--q-ink-4)"
					strokeWidth={1.3}
					strokeLinejoin="round"
				/>
				{aheadSegs.map((d, i) => (
					<path
						key={`a${i}`}
						d={d}
						fill="none"
						stroke="var(--q-ink-3)"
						strokeWidth={2}
						strokeDasharray="1 6"
						strokeLinecap="round"
					/>
				))}
				{doneSegs.map((d, i) => (
					<path key={`d${i}`} d={d} fill="none" stroke="var(--q-teal)" strokeWidth={3} strokeLinecap="round" />
				))}
				<g transform={`translate(${summitX} ${summitY})`}>
					<circle
						r={4.5}
						fill={stageDone ? "var(--q-teal)" : "var(--q-card)"}
						stroke={stageDone ? "var(--q-teal)" : "var(--q-ink-2)"}
						strokeWidth={2}
					/>
					<path
						d="M 0 -4.5 V -22 M 0 -22 H 12 L 8 -17 L 12 -12 H 0"
						fill={stageDone ? "var(--q-teal)" : "none"}
						stroke={stageDone ? "var(--q-teal)" : "var(--q-ink-2)"}
						strokeWidth={1.8}
						strokeLinejoin="round"
						strokeLinecap="round"
					/>
				</g>
				<text
					x={summitX > VW / 2 ? summitX - 18 : summitX + 18}
					y={summitY + 4}
					textAnchor={summitX > VW / 2 ? "end" : "start"}
					className="fill-ink-2"
					fontSize={11}
					fontWeight={600}
					style={HALO}
				>
					{summit}
				</text>
				{chapters.map((ch, i) => {
					const cx = nodeX(i);
					const cy = y(i);
					const current = ch.id === currentId;
					const left = cx < VW / 2;
					const lx = left ? cx + R + 10 : cx - R - 10;
					const locked = !ch.open && !ch.cleared;
					return (
						<g key={ch.id} aria-hidden="true">
							<circle
								cx={cx}
								cy={cy}
								r={R}
								fill={ch.cleared ? "var(--q-teal)" : current ? "var(--q-teal-wash)" : "var(--q-card)"}
								stroke={ch.cleared ? "var(--q-teal)" : current ? "var(--q-teal)" : "var(--q-line-2)"}
								strokeWidth={current ? 2 : 1.5}
								strokeDasharray={locked ? "3 3" : undefined}
							/>
							{ch.cleared ? (
								<path
									d={`M ${cx - 5} ${cy} l 3.5 3.5 l 6.5 -7`}
									fill="none"
									stroke="var(--q-on-teal)"
									strokeWidth={2.2}
									strokeLinecap="round"
									strokeLinejoin="round"
								/>
							) : locked ? (
								<g
									transform={`translate(${cx - 5} ${cy - 6})`}
									fill="none"
									stroke="var(--q-ink-3)"
									strokeWidth={1.6}
									strokeLinecap="round"
								>
									<rect x="0.5" y="4.5" width="9" height="7" rx="1.5" />
									<path d="M 2.5 4.5 V 3 a 2.5 2.5 0 0 1 5 0 V 4.5" />
								</g>
							) : (
								<text
									x={cx}
									y={cy + 4.5}
									textAnchor="middle"
									fontSize={12}
									fontWeight={600}
									className={current ? "fill-teal-2" : "fill-ink-2"}
								>
									{i + 1}
								</text>
							)}
							<text
								x={lx}
								y={cy + 4.5}
								textAnchor={left ? "start" : "end"}
								fontSize={13}
								fontWeight={600}
								className={ch.open || ch.done ? "fill-foreground" : "fill-ink-3"}
								style={HALO}
							>
								{ch.title}
							</text>
						</g>
					);
				})}
				{climber && (
					<g aria-hidden="true">
						<circle cx={climber[0]} cy={climber[1]} r={7} fill="var(--q-card)" />
						<circle cx={climber[0]} cy={climber[1]} r={4.5} fill="var(--q-teal)" />
					</g>
				)}
			</svg>
		</div>
	);
}

function summitSign(stage: Stage, goal: string): string {
	const next = STAGES[STAGES.findIndex((s) => s.id === stage.id) + 1];
	return stage.level === goal || !next ? `${stage.level} · your goal` : `${next.level} · ${next.title}`;
}

interface ClimbProps {
	selectedStage?: Stage["id"];
	view?: "chapters" | "mountain";
	state: CurriculumState | null;
	next?: string;
	mode?: "compact" | "full";
	goalLevel: string;
	goals?: ReadonlySet<string>;
	weak?: WeakSpotSummary[];
	exams?: Record<string, ExamSummary>;
	arc?: Record<string, ArcFacts>;
	busy?: boolean;
	onTutor: (unit: UnitState) => void;
	onScene: (scene: string, unit: UnitState) => void;
}

export function Climb({
	selectedStage,
	state,
	next,
	view = "chapters",
	mode = "compact",
	goalLevel,
	goals,
	weak,
	exams,
	arc,
	busy = false,
	onTutor,
	onScene,
}: ClimbProps) {
	const weakBy = new Map((weak ?? []).map((w) => [w.unit as string, w]));

	if (!state) return <ClimbSkeleton compact={mode === "compact"} view={view} />;
	const currentStage = STAGES.find((s) => s.level === state.level) ?? STAGES[0]!;
	const stages: Stage[] =
		mode === "compact" ? [currentStage] : STAGES.filter((s) => !selectedStage || s.id === selectedStage);
	const unitRows = (units: readonly UnitState[]) =>
		units.map((u) => (
			<li key={u.id}>
				<UnitRow
					unit={u}
					active={u.id === next}
					starred={goals?.has(u.id) ?? false}
					weak={weakBy.get(u.id)}
					busy={busy}
					onTutor={onTutor}
					onScene={onScene}
				/>
			</li>
		));
	const chapterUnits = (ch: ChapterState) => {
		const facts = arc?.[ch.id];
		if (!facts)
			return (
				<ol className="flex flex-col gap-0.5" data-testid={`climb-units-${ch.id}`}>
					{unitRows(ch.units)}
				</ol>
			);
		const following = state.chapters[state.chapters.indexOf(ch) + 1];
		return (
			<ol className="flex flex-col gap-3 pt-1" data-testid={`climb-units-${ch.id}`}>
				{chapterSteps(ch, facts).map((step, i) => (
					<li key={step.id} data-testid={`step-${ch.id}-${step.id}`} data-status={step.status}>
						<StepHead step={step} n={i + 1} />
						<ol className="flex flex-col gap-0.5">
							{unitRows(step.units)}
							{step.id === "story" && step.units.length === 0 && ch.open && (
								<li>
									<StepLink href="/read">
										{step.status === "done" ? "Read another story" : "Read a story at your level"}
									</StepLink>
								</li>
							)}
							{step.id === "scene" && step.href && step.status !== "done" && ch.open && (
								<li>
									<StepLink href={step.href}>Practice the scene</StepLink>
								</li>
							)}
							{step.id === "exam" && ch.open && exams?.[ch.id] && (
								<li>
									<ExamRow
										chapterId={ch.id}
										summary={exams[ch.id]!}
										opens={following && !following.open ? following.title : undefined}
									/>
								</li>
							)}
						</ol>
					</li>
				))}
			</ol>
		);
	};

	if (state.chapters.length === 0) {
		return (
			<EmptyState testid="climb-empty" title="Your climb is not set up yet">
				<p>
					This page lists every level from A1 to your goal, with the chapters and units in each. It fills in once your
					level and goal are set.
				</p>
			</EmptyState>
		);
	}

	if (mode === "full" && view === "mountain") {
		return (
			<div className="flex flex-col gap-10" data-testid="climb" data-view="mountain">
				{[...stages].reverse().map((stage) => {
					const chapters = state.chapters.filter((c) => c.stage === stage.id);
					const done = chapters.reduce((n, c) => n + c.doneCount, 0);
					const total = chapters.reduce((n, c) => n + c.total, 0);
					const current = stage.id === currentStage.id;
					return (
						<section
							key={stage.id}

							className="grid grid-cols-[minmax(0,1fr)] gap-6 @3xl:grid-cols-[19.5rem_minmax(0,1fr)]"
							data-testid={`stage-${stage.id}`}
							aria-labelledby={`stage-${stage.id}-title`}
						>
							<div>
								<h2 id={`stage-${stage.id}-title`} className="q-sh">
									<span className={cn("q-pill", !current && "grey")}>{stage.level}</span>
									{stage.title}
									<small className="q-num">
										{done} of {total} units
									</small>
								</h2>
								<ClimbMap
									stage={stage}
									chapters={chapters}
									currentId={state.current}
									summit={summitSign(stage, goalLevel)}
								/>
								<p className="mt-3 text-[13px] text-ink-3">{stage.blurb}</p>
							</div>
							<ol className="flex flex-col gap-2">
								{chapters.map((ch, i) => (
									<ChapterCard
										key={ch.id}
										chapter={ch}
										index={i}
										current={ch.id === state.current}
										defaultOpen={ch.id === state.current || (ch.open && !ch.cleared)}
									>
										{chapterUnits(ch)}
									</ChapterCard>
								))}
							</ol>
						</section>
					);
				})}
			</div>
		);
	}

	return (
		<div className="flex flex-col gap-10" data-testid="climb" data-view="chapters">
			{stages.map((stage) => {
				const chapters = state.chapters.filter((c) => c.stage === stage.id);
				const done = chapters.reduce((n, c) => n + c.doneCount, 0);
				const total = chapters.reduce((n, c) => n + c.total, 0);
				const current = stage.id === currentStage.id;
				const goal = stage.level === goalLevel;
				return (
					<section
						key={stage.id}

						data-testid={`stage-${stage.id}`}
						aria-labelledby={`stage-${stage.id}-title`}
					>
						<h2 id={`stage-${stage.id}-title`} className="q-sh">
							<span className={cn("q-pill", !current && "grey")}>{stage.level}</span>
							{stage.title}
							<small className="q-num">
								{done} of {total} units{goal ? " · your goal" : ""}
							</small>
						</h2>
						{mode === "full" && <p className="-mt-1 mb-3 max-w-2xl text-[13px] text-ink-3">{stage.blurb}</p>}
						<StageStrip chapters={chapters} currentId={state.current} />
						<ol className="mt-4 flex flex-col gap-2">
							{chapters.map((ch, i) => (
								<ChapterCard
									key={ch.id}
									chapter={ch}
									index={i}
									current={ch.id === state.current}
									defaultOpen={
										mode === "compact" ? ch.id === state.current : ch.id === state.current || (ch.open && !ch.cleared)
									}
								>
									{chapterUnits(ch)}
								</ChapterCard>
							))}
						</ol>
					</section>
				);
			})}
			{mode === "compact" && (
				<Link
					href="/curriculum"
					className="-mt-4 inline-flex items-center gap-1.5 px-1 text-xs font-semibold text-ink-3 hover:text-ink-2"
					data-testid="climb-whole"
				>
					<MapIcon className="size-3.5" strokeWidth={1.6} />
					See the whole climb
				</Link>
			)}
		</div>
	);
}

function StepHead({ step, n }: { step: ArcStepState; n: number }) {
	const isDone = step.status === "done";
	return (
		<h3 className="flex items-baseline gap-2 px-2 pb-0.5 text-sm">
			<span className={cn("font-semibold", step.status === "now" ? "text-teal-2" : "text-ink-2")}>
				{n}. <StepName step={step} />
			</span>
			<span className="ms-auto shrink-0 text-xs text-ink-3">
				{isDone ? "Done" : step.total > 1 ? `${step.done} of ${step.total}` : step.status === "now" ? "Next" : ""}
			</span>
		</h3>
	);
}

function StepLink({ href, children }: { href: string; children: React.ReactNode }) {
	return (
		<Link
			href={href}
			className="flex min-h-11 items-center justify-between gap-3 rounded-xl px-2 text-sm font-medium text-teal-2 hover:bg-well"
		>
			{children}
			<QIcon name="chev" className="shrink-0" />
		</Link>
	);
}

function ChapterCard({
	chapter: ch,
	index,
	current,
	defaultOpen,
	children,
}: {
	chapter: ChapterState;
	index: number;
	current: boolean;
	defaultOpen: boolean;
	children: React.ReactNode;
}) {
	const [open, setOpen] = useState(defaultOpen);
	const sub = ch.open ? `${ch.doneCount} of ${ch.total} units · ${ch.tagline}` : (ch.needs ?? ch.tagline);
	return (
		<li
			className={cn("q-card", current && "shadow-[var(--q-raise),inset_0_0_0_1.5px_var(--q-teal-line)]")}
			data-testid={`chapter-${ch.id}`}
		>
			<button
				type="button"
				onClick={() => setOpen((o) => !o)}
				className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-well"
				aria-expanded={open}
			>
				<ChapterMark mark={markOf(ch, current)} label={index + 1} />
				<span className="min-w-0 flex-1">
					<span className={cn("block text-sm font-semibold", ch.open || ch.done ? "text-foreground" : "text-ink-4")}>
						{ch.title}
						{current && !ch.cleared && <span className="ml-2 text-xs text-teal-2">You’re here</span>}
					</span>
					<span className={cn("block text-xs text-ink-3", ch.open && "truncate")}>{sub}</span>
				</span>
				<ChevronDownIcon
					className={cn("size-4 shrink-0 text-ink-3 transition-transform duration-150 ease-out", !open && "-rotate-90")}
					strokeWidth={1.6}
				/>
			</button>
			<div
				className={cn(
					"grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none",
					open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
				)}
				inert={!open || undefined}
			>
				<div className="overflow-hidden">
					<div className="px-2 pb-2">{children}</div>
				</div>
			</div>
		</li>
	);
}

function ClimbSkeleton({ compact, view }: { compact: boolean; view: "chapters" | "mountain" }) {
	if (!compact && view === "mountain") {
		return (
			<div
				role="status"
				aria-busy="true"
				aria-label="Loading your climb"
				data-testid="climb-loading"
				className="grid grid-cols-[minmax(0,1fr)] gap-6 @3xl:grid-cols-[19.5rem_minmax(0,1fr)]"
			>
				<div className="aspect-[312/392] w-full animate-pulse rounded-xl bg-well motion-reduce:animate-none" />
				<div className="h-96 w-full animate-pulse rounded-xl bg-well motion-reduce:animate-none" />
			</div>
		);
	}
	return (
		<div role="status" aria-busy="true" aria-label="Loading your climb" data-testid="climb-loading">
			<div className={cn("w-full animate-pulse rounded-xl bg-well", compact ? "h-72" : "h-96")} />
		</div>
	);
}
