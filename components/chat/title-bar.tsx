import { ChatExportMenu } from "@/components/chat-export";
import type { useSessionTitle } from "@/components/chat/use-session-title";
import { SidebarToggle } from "@/components/sidebar";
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
		<header
			className={cn(
				"lanna-wco-gutter sticky top-0 z-10 flex h-15 items-center gap-3 bg-background px-3 select-none",
				!renaming && "lanna-drag",
			)}
		>
			<SidebarToggle />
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
		</header>
	);
}
