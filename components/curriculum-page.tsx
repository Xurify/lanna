"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { LearningNav } from "@/components/learning-nav";
import { usePathname, useRouter } from "next/navigation";

import { SettingsLink } from "@/components/settings/settings-link";
import { useStrongKeyless, useZeroKeys } from "@/components/setup-cta";

const SetupDialog = dynamic(() => import("@/components/setup-dialog").then((module) => module.SetupDialog), {
	ssr: false,
});
import { Climb } from "@/components/climb";
import { CLIMB_VIEWS, saveClimbView, type ClimbView } from "@/lib/climb-view";
import { startTutorChat } from "@/components/lesson/tutor";
import {
	STAGES,
	type StageId,
	curriculumUnit,
	purposeGoals,
	speakScene,
	tutorUnitPrompt,
	type ArcFacts,
	type CurriculumState,
	type ExamSummary,
	type LearnerGoal,
	type UnitState,
	type WeakSpotSummary,
} from "@/src/core";

export function CurriculumPage({
	initialView = "chapters",
	initialConfigured,
	state,
	next,
	goal,
	weak = [],
	exams = {},
	arc,
}: {
	initialView?: ClimbView;
	initialConfigured: boolean;
	state: CurriculumState | null;
	next: string;
	goal: LearnerGoal;
	weak?: WeakSpotSummary[];
	exams?: Record<string, ExamSummary>;
	arc?: Record<string, ArcFacts>;
}) {
	const router = useRouter();
	const pathname = usePathname();
	const current = state?.chapters.find((ch) => ch.id === state.current);
	const [selected, setSelected] = useState<StageId | null>(null);
	const stage = selected ?? current?.stage ?? STAGES[0]!.id;
	const [view, setView] = useState<ClimbView>(initialView);
	const tabs = useRef<Record<string, HTMLButtonElement | null>>({});
	const choose = (next: ClimbView) => {
		setView(next);
		saveClimbView(next);
		// history.replaceState changes the URL without a navigation or a scroll reset.
		window.history.replaceState(null, "", next === "chapters" ? pathname : `${pathname}?view=${next}`);
	};
	const onTabKey = (e: React.KeyboardEvent, i: number) => {
		const to =
			e.key === "ArrowRight"
				? i + 1
				: e.key === "ArrowLeft"
					? i - 1
					: e.key === "Home"
						? 0
						: e.key === "End"
							? CLIMB_VIEWS.length - 1
							: null;
		if (to === null) return;
		e.preventDefault();
		const target = CLIMB_VIEWS[(to + CLIMB_VIEWS.length) % CLIMB_VIEWS.length]!;
		choose(target.id);
		tabs.current[target.id]?.focus();
	};
	const [configured, setConfigured] = useState(initialConfigured);
	const [setupOpen, setSetupOpen] = useState(false);
	const [pending, setPending] = useState<null | (() => Promise<void>)>(null);
	const [busy, setBusy] = useState(false);
	const [tutorError, setTutorError] = useState<string | null>(null);
	const zeroKeys = useZeroKeys();
	const strongKeyless = useStrongKeyless();

	const runTutor = (run: () => Promise<void>) => {
		setBusy(true);
		setTutorError(null);
		void run().catch(() => {
			setBusy(false);
			setTutorError("Could not open the tutor right now.");
		});
	};

	const withTutor = (run: () => Promise<void>) => {
		if (!configured || zeroKeys || strongKeyless) {
			setPending(() => run);
			setSetupOpen(true);
			return;
		}
		runTutor(run);
	};
	const onTutor = (u: UnitState) => {
		const unit = curriculumUnit(u.id);
		if (!unit) return;
		withTutor(() =>
			startTutorChat(router, {
				title: unit.title,
				prompt: tutorUnitPrompt(unit),
				activity: "tutor",
				unit: unit.id,
			}),
		);
	};
	const onScene = (sceneId: string) => {
		if (speakScene(sceneId)) router.push(`/speak/tutor?scene=${sceneId}`);
	};

	return (
		<div className="relative min-h-dvh bg-background">
			<LearningNav />
			<main className="learning-column pt-5 pb-16 sm:pt-6 @container" data-testid="curriculum">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<h1 className="text-[28px] font-semibold leading-tight tracking-[-0.025em] sm:text-[34px]">Your path</h1>
					<div
						role="tablist"
						aria-label="How to read the climb"
						className="q-segc grid grid-cols-2"
						data-testid="climb-views"
					>
						{CLIMB_VIEWS.map((v, i) => (
							<button
								key={v.id}
								ref={(el) => {
									tabs.current[v.id] = el;
								}}
								type="button"
								role="tab"
								id={`climb-tab-${v.id}`}
								aria-selected={view === v.id}
								aria-controls="climb-panel"
								tabIndex={view === v.id ? 0 : -1}

								onClick={() => choose(v.id)}
								onKeyDown={(e) => onTabKey(e, i)}
								data-testid={`climb-view-${v.id}`}
							>
								{v.label}
							</button>
						))}
					</div>
				</div>
				{state && (
					<>
						<p className="mt-2 text-sm text-ink-2">
							{current ? current.stage.toUpperCase() + " · " + current.title + " · " : ""}
							{state.done} of {state.total} required units · Goal {goal.level}
						</p>
						<nav aria-label="Course stages" className="mt-4 grid grid-cols-4 gap-2">
							{STAGES.map((s) => {
								const chapters = state.chapters.filter((ch) => ch.stage === s.id);
								const done = chapters.reduce((n, ch) => n + ch.doneCount, 0),
									total = chapters.reduce((n, ch) => n + ch.total, 0);
								return (
									<button
										key={s.id}
										type="button"
										aria-pressed={stage === s.id}
										disabled={!total}
										onClick={() => setSelected(s.id)}
										className="min-h-14 rounded-lg px-2.5 py-2 text-center text-sm text-ink-2 sm:px-3 sm:text-left hover:bg-well aria-pressed:bg-well aria-pressed:text-teal-2"
									>
										<b>{s.level}</b>
										<span className="ml-1 @max-2xl:sr-only">{s.title}</span>
										<span className="sr-only">
											{done} of {total} units
										</span>
										<span aria-hidden className="mt-2 block h-1.5 overflow-hidden rounded-full bg-[var(--q-line-2)]">
											<span
												className="block h-full rounded-full bg-teal"
												style={{ width: (total ? (done / total) * 100 : 0) + "%" }}
											/>
										</span>
									</button>
								);
							})}
						</nav>
					</>
				)}

				{tutorError && (
					<p role="alert" className="mt-4 font-prose text-sm text-miss" data-testid="curriculum-tutor-error">
						{tutorError}{" "}
						<SettingsLink className="underline underline-offset-2 hover:text-foreground">
							Check Settings → AI models
						</SettingsLink>
						.
					</p>
				)}
				<div className="mt-6" role="tabpanel" id="climb-panel" aria-labelledby={`climb-tab-${view}`}>
					<Climb
						selectedStage={stage}
						view={view}
						state={state}
						next={next}
						mode="full"
						goalLevel={goal.level}
						goals={purposeGoals(goal.purposes ?? [])}
						weak={weak}
						exams={exams}
						arc={arc}
						busy={busy}
						onTutor={onTutor}
						onScene={onScene}
					/>
				</div>
			</main>
			{setupOpen && (
				<SetupDialog
					open={setupOpen}
					onClose={() => setSetupOpen(false)}
					onDone={() => {
						setConfigured(true);
						setSetupOpen(false);
						const run = pending;
						setPending(null);
						if (run) runTutor(run);
					}}
				/>
			)}
		</div>
	);
}
