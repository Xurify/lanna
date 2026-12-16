"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { Composer } from "@/components/composer";
import { DiacriticBar } from "@/components/diacritic-bar";
import { DictationBar, joinDictation, useDictation } from "@/components/dictation";
import { VoiceModeButton } from "@/components/chat/voice-mode-button";
import { useVoiceModeSetting } from "@/components/chat/voice-setting";
import { useFieldCycle } from "@/components/field-cycle";
import { SidebarToggle, timeAgo } from "@/components/sidebar";
import { useStrongKeyless, useZeroKeys, ZeroKeysPill } from "@/components/setup-cta";

const SetupDialog = dynamic(() => import("@/components/setup-dialog").then((module) => module.SetupDialog), {
	ssr: false,
});
import { useActiveLanguage } from "@/components/speech";
import { StatsBar } from "@/components/stats-bar";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ComposerActions } from "@/components/composer-actions";
import { ChatDraft, type ChatStarterTopic } from "@/components/chat-draft";

const DOCK = "mx-auto w-full max-w-[46rem] px-4";

function practiceIdeasFor(language?: string): readonly string[] {
	if (language === "Slovak") {
		return [
			"Verb endings in the present",
			"Accusative after mám, vidím",
			"Where? v, na + locative",
			"Past tense -l, -la, -lo",
		];
	}
	if (language === "Russian") {
		return [
			"Verb endings in the present",
			"Accusative after вижу, знаю",
			"Where? в, на + prepositional",
			"Past tense -л, -ла, -ло, -ли",
		];
	}
	if (language === "Estonian") {
		return [
			"ma- and da-infinitive",
			"Partitive object after näen, tahan",
			"Where? -s (inessive) vs -sse (illative)",
			"Past tense -si- and negative ei + -nud",
		];
	}
	return [
		"Verb endings in the present",
		"Talking about the past",
		"Asking questions naturally",
		"Word order in everyday sentences",
	];
}

export async function startDraftSession(
	text: string,
	fetchLike: typeof fetch,
	mode?: "practice" | "chat",
): Promise<string | null> {
	const trimmed = text.trim();
	if (!trimmed) return null;
	const response = await fetchLike("/api/chats", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(mode ? { title: trimmed, kind: mode } : { title: trimmed }),
	});
	if (!response.ok) {
		const data = (await response.json().catch(() => ({}))) as { message?: string };
		throw new Error(data.message || "Could not start the session. Try again.");
	}
	const { id } = (await response.json()) as { id: string };
	return `/chat/${id}?prompt=${encodeURIComponent(trimmed)}`;
}

async function createChatSession(text: string, fetchLike: typeof fetch): Promise<{ id: string; title: string } | null> {
	const trimmed = text.trim();
	if (!trimmed) return null;
	const response = await fetchLike("/api/chats", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ title: trimmed, kind: "chat" }),
	});
	if (!response.ok) {
		const data = (await response.json().catch(() => ({}))) as { message?: string };
		throw new Error(data.message || "Could not start the session. Try again.");
	}
	return (await response.json()) as { id: string; title: string };
}

const loadChat = () => import("@/components/chat").then((m) => m.Chat);
const Chat = dynamic(loadChat, { ssr: false });

export function DraftShell({
	busy,
	text,
	onChange,
	onSend,
	setupCta,
	language,
	error,
	mode = "practice",
}: {
	busy: boolean;
	text: string;
	onChange: (value: string) => void;
	onSend: () => void;
	mode?: "practice";
	language?: string;
	error?: string | null;
	setupCta?: ReactNode;
}) {
	const activeLanguage = useActiveLanguage();
	const practiceIdeas = practiceIdeasFor(language || activeLanguage?.english);
	const cycleComposer = useCallback(
		(): readonly HTMLElement[] =>
			Array.from(document.querySelectorAll<HTMLElement>('[data-testid="composer"] textarea')),
		[],
	);
	useFieldCycle(cycleComposer);
	const dictation = useDictation({
		append: (t) => onChange(joinDictation(text, t)),
	});
	const voiceOn = useVoiceModeSetting();
	const canSend = text.trim().length > 0 || dictation.active;
	const handleSend = () => {
		if (dictation.active) {
			void dictation.finish().then(onSend);
			return;
		}
		onSend();
	};
	const composerInputRef = useRef<HTMLTextAreaElement>(null);
	const dictationWasActiveRef = useRef(false);
	useEffect(() => {
		if (dictation.active) {
			dictationWasActiveRef.current = true;
		} else if (dictationWasActiveRef.current) {
			dictationWasActiveRef.current = false;
			composerInputRef.current?.focus();
		}
	}, [dictation.active]);
	return (
		<div className="relative flex h-dvh">
			{/* Electron resolves drag and no-drag regions by DOM order: later no-drag controls carve out of the drag strip. */}
			<div className="lanna-drag absolute inset-x-0 top-0 h-13" aria-hidden="true" />
			<div className="flex min-w-0 flex-1 flex-col">
				<div className="relative flex min-h-0 flex-1">
					<div className="flex min-h-0 w-full flex-1 flex-col" data-testid="draft-surface">
						<div className="flex min-h-0 flex-1 items-end justify-center overflow-y-auto px-4 pb-10 pt-6">
							<div className="flex max-w-xl flex-col items-center gap-4 text-center">
								<div className="max-w-md space-y-1.5">
									<h3 className="font-ui text-3xl font-semibold tracking-tight text-foreground">
										{mode === "practice" ? "What should we drill?" : "What do you want to learn?"}
									</h3>
									<p className="text-base text-muted-foreground">
										{mode === "practice"
											? "Short drills on one thing. Describe it, pick skills, or paste a sentence of your own."
											: "Your tutor asks a few quick questions to see what you know, then teaches from there."}
									</p>
								</div>
								<div
									className="pointer-events-auto mt-3 flex max-w-lg flex-wrap justify-center gap-2"
									data-testid="draft-suggestions"
								>
									{practiceIdeas.map((idea) => (
										<button
											key={idea}
											type="button"
											onClick={() => {
												onChange(idea);
												composerInputRef.current?.focus();
											}}
											className="rounded-full bg-card px-4 py-2 font-ui text-sm font-medium text-foreground shadow-raise transition-colors hover:bg-well"
										>
											{idea}
										</button>
									))}
								</div>
							</div>
						</div>
						<div className="w-full pb-3">
							<div className={cn(DOCK, mode === "practice" || setupCta ? "pt-9" : "pt-1")}>
								<ComposerActions setup={setupCta} />
								<div className="pointer-events-auto overflow-hidden rounded-xl bg-card shadow-raise-hi">
									<Composer
										busy={busy}
										value={text}
										onChange={onChange}
										onSend={handleSend}
										onStop={() => {}}
										canSend={canSend}
										inputRef={composerInputRef}
										autoFocus
										onEscape={dictation.active ? dictation.cancel : undefined}
										placeholder={mode === "practice" ? "What do you want to practice?" : "What do you want to learn?"}
									/>
								</div>
								{error && (
									<p role="alert" className="mt-2 font-ui text-sm text-miss">
										{error}
									</p>
								)}
								<div className="mt-1.5">
									<DiacriticBar />
								</div>
								<StatsBar
									dictationSlot={
										<div className="flex min-w-0 flex-1 items-center gap-2">
											<VoiceModeButton voice={{ on: voiceOn, speaking: false }} answerByVoice={!dictation.needsSetup} />
											<DictationBar dictation={dictation} compactOnMobile />
										</div>
									}
									turns={[]}
								/>
							</div>
						</div>
					</div>
				</div>
			</div>
			<header className="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-2 px-3 py-2">
				<div className="pointer-events-auto">
					<SidebarToggle />
				</div>
			</header>
		</div>
	);
}

export function NewSession({
	initialConfigured,
	mode = "chat",
	language = "",
	weakTopics = [],
	recent = [],
}: {
	initialConfigured: boolean;
	mode?: "chat" | "practice";
	language?: string;
	weakTopics?: readonly ChatStarterTopic[];
	recent?: ReadonlyArray<{ id: string; title: string; updatedAt: string }>;
}) {
	const router = useRouter();
	const pathname = usePathname();
	const [text, setText] = useState("");
	const [started, setStarted] = useState<{ id: string; title: string; prompt: string } | null>(null);
	const [shownPath, setShownPath] = useState(pathname);
	if (pathname !== shownPath) {
		setShownPath(pathname);
		if (pathname === "/chat/new") setStarted(null);
	}
	// Next.js stores router state via history.replaceState, so Back or Forward to the chat URL restores this page.
	// A soft refresh there leaves the next Forward on the chat, so the page loads in full.
	const strandedOnChat = started === null && pathname !== "/chat/new";
	useEffect(() => {
		if (strandedOnChat) window.location.reload();
	}, [strandedOnChat]);
	const chatPreloadedRef = useRef(false);
	const preloadChat = useCallback(() => {
		if (mode === "chat" && !chatPreloadedRef.current) {
			chatPreloadedRef.current = true;
			void loadChat();
		}
	}, [mode]);
	const textRef = useRef("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const applyText = (value: string) => {
		textRef.current = value;
		setText(value);
		setError(null);
		if (value.trim().length > 0) preloadChat();
	};

	const [configured, setConfigured] = useState(initialConfigured);
	const zeroKeys = useZeroKeys();
	const strongKeyless = useStrongKeyless();
	const [setupOpen, setSetupOpen] = useState(false);

	const sendingRef = useRef(false);
	const send = useCallback(() => {
		const draft = textRef.current.trim();
		if (!draft || busy || sendingRef.current) return;
		if (!configured) {
			setSetupOpen(true);
			return;
		}
		if (zeroKeys || strongKeyless) {
			setSetupOpen(true);
			return;
		}
		setBusy(true);
		setError(null);
		if (mode === "chat") {
			sendingRef.current = true;
			void createChatSession(draft, fetch)
				.finally(() => {
					sendingRef.current = false;
				})
				.then((chat) => {
					setBusy(false);
					if (!chat || window.location.pathname !== "/chat/new") return;
					applyText("");
					setStarted({ ...chat, prompt: draft });
					window.history.replaceState(null, "", `/chat/${chat.id}`);
				})
				.catch((failure: unknown) => {
					setBusy(false);
					setError(failure instanceof Error ? failure.message : "Could not start the session. Try again.");
				});
			return;
		}
		void startDraftSession(draft, fetch, mode)
			.then((target) => {
				if (target) router.push(target);
				else setBusy(false);
			})
			.catch((failure: unknown) => {
				setBusy(false);
				setError(failure instanceof Error ? failure.message : "Could not start the session. Try again.");
			});
	}, [busy, router, configured, zeroKeys, strongKeyless, mode]);

	if (strandedOnChat) return null;
	if (started) {
		return (
			<Chat
				key={started.id}
				chatId={started.id}
				title={started.title}
				kind="chat"
				initialMessages={[]}
				initialPrompt={started.prompt}
				initialConfigured
			/>
		);
	}

	return (
		<>
			{(() => {
				const setupCta = zeroKeys ? (
					<ZeroKeysPill inline onOpen={() => setSetupOpen(true)} />
				) : (
					!configured && (
						<button
							type="button"
							data-testid="setup-cta"
							onClick={() => setSetupOpen(true)}
							className={cn(
								buttonVariants({ variant: "accent-soft", size: "sm" }),
								"cursor-pointer rounded-full font-ui font-semibold",
							)}
						>
							Add an AI key
						</button>
					)
				);
				return mode === "chat" ? (
					<ChatDraft
						busy={busy}
						text={text}
						onChange={applyText}
						onSend={send}
						language={language}
						error={error}
						setupCta={setupCta}
						weakTopics={weakTopics}
						recent={recent.map((item) => ({ id: item.id, title: item.title, when: timeAgo(item.updatedAt) }))}
					/>
				) : (
					<DraftShell
						busy={busy}
						text={text}
						onChange={applyText}
						onSend={send}
						mode={mode}
						language={language}
						error={error}
						setupCta={setupCta}
					/>
				);
			})()}
			{setupOpen && (
				<SetupDialog
					open={setupOpen}
					onClose={() => setSetupOpen(false)}
					onDone={() => {
						setConfigured(true);
						setSetupOpen(false);
					}}
				/>
			)}
		</>
	);
}
