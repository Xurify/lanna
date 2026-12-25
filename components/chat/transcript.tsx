import { Fragment, useMemo } from "react";
import { LearnerLineView } from "@/components/chat-voice";
import { AskedAbout } from "@/components/chat/asked-about";
import { LiveStatus, type LiveStatusProps } from "@/components/chat/live-status";
import { TutorReply } from "@/components/chat/tutor-reply";
import { isTurnRunning } from "@/components/session/state";
import { learnerLines, messageText, type AskedAbout as AskedAboutData } from "@/src/core";

interface TranscriptProps extends LiveStatusProps {
	about: AskedAboutData | null;
	onPageTitle: (element: HTMLHeadingElement | null) => void;
}

export function Transcript({ about, onPageTitle, ...live }: TranscriptProps) {
	const { messages, status, busy } = live;
	const lines = useMemo(() => learnerLines(messages), [messages]);
	const newestLine = Math.max(-1, ...lines.keys());
	const running = isTurnRunning(status);
	return (
		<div data-chat-page="" className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-6 pt-10">
			{messages.length === 0 && (about ? <AskedAbout about={about} /> : !busy && <EmptyPage />)}
			{messages.map((message, index) => {
				const line = lines.get(index);
				const recede = busy && index < newestLine;
				return (
					<Fragment key={message.id}>
						{message.role === "assistant" && (
							<TutorReply message={message} writing={running && index === messages.length - 1} recede={recede} />
						)}
						{message.role === "user" && !line && <SummaryLine />}
						{line && (
							<LearnerLineView
								line={line}
								text={messageText(message)}
								recede={recede}
								titleRef={line.kind === "title" ? onPageTitle : undefined}
							/>
						)}
						{about && index === 0 && <AskedAbout about={about} />}
					</Fragment>
				);
			})}
			<LiveStatus {...live} />
		</div>
	);
}

function EmptyPage() {
	return (
		<div className="flex flex-1 flex-col items-center justify-center gap-1.5 p-8 text-center">
			<h1 className="font-ui text-2xl font-semibold tracking-tight text-foreground">A blank page</h1>
			<p className="text-base text-pretty text-ink-3">Ask anything about the language.</p>
		</div>
	);
}

function SummaryLine() {
	return (
		<p data-testid="summary-line" className="my-2 flex items-center gap-4 font-ui text-xs text-pretty text-ink-3">
			<span className="h-px flex-1 bg-border" aria-hidden />
			Your tutor remembers everything above in short notes
			<span className="h-px flex-1 bg-border" aria-hidden />
		</p>
	);
}
