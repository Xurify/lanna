import { ChatExportMenu } from "@/components/chat-export";
import type { useSessionTitle } from "@/components/chat/use-session-title";
import { TopBar } from "@/components/top-bar";
import { Hint } from "@/components/ui/hint";
import { cn } from "@/lib/utils";
import type { LannaMessage } from "@/src/core";

interface TitleBarProps {
	chatId: string;
	title: ReturnType<typeof useSessionTitle>;
	titleOnPage: boolean;
	record: LannaMessage[];
}

export function TitleBar({ chatId, title, titleOnPage, record }: TitleBarProps) {
	const { renaming, titleText, titleDraft, titleInputRef } = title;
	return (
		<TopBar bare drag={!renaming}>
			{renaming ? (
				<input
					ref={titleInputRef}
					aria-label="Chat title"
					value={titleDraft}
					spellCheck={false}
					onChange={(event) => title.setTitleDraft(event.target.value)}
					onBlur={() => void title.commitRename(titleDraft)}
					onKeyDown={(event) => {
						if (event.key === "Enter") void title.commitRename(titleDraft);
						if (event.key !== "Escape") return;
						event.stopPropagation();
						title.cancelRename();
					}}
					className="lanna-no-drag h-9 min-w-[12ch] max-w-[70%] shrink-0 rounded-lg bg-well px-2.5 font-ui text-sm font-medium text-foreground outline-none [field-sizing:content]"
				/>
			) : (
				<Hint label="Rename chat" action="rename-session" side="bottom">
					<button
						type="button"
						onClick={title.beginRename}
						inert={titleOnPage}
						className={cn(
							"lanna-no-drag q-hit -mx-1.5 min-w-4 shrink cursor-text truncate rounded-md px-1.5 text-start font-ui text-sm font-medium text-ink-3 transition-[color,opacity] hover:text-foreground",
							titleOnPage && "opacity-0",
						)}
					>
						{titleText}
					</button>
				</Hint>
			)}
			<div className="min-w-4 flex-1" aria-hidden="true" />
			{record.length > 0 && <ChatExportMenu chatId={chatId} title={titleText} messages={record} />}
		</TopBar>
	);
}
