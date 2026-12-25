import type { ReactNode, RefObject } from "react";
import { ArchiveIcon, ArchiveRestoreIcon, FileDownIcon, PencilIcon, Trash2Icon, type LucideIcon } from "lucide-react";
import { MenuShell } from "@/components/menu-shell";
import { CapLabel } from "@/components/ui/cap-label";
import { cn } from "@/lib/utils";
import type { ChatListItem } from "@/src/core";

interface ChatMenuProps {
	chat: ChatListItem;
	anchorRef: RefObject<HTMLElement | null>;
	onDismiss: () => void;
	onRename: () => void;
	onArchive: () => void;
	onDelete: () => void;
}

const ROW = "flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-start transition-colors";

export function ChatMenu({ chat, anchorRef, onDismiss, onRename, onArchive, onDelete }: ChatMenuProps) {
	const choose = (action: () => void) => () => {
		onDismiss();
		action();
	};
	return (
		<MenuShell
			anchorRef={anchorRef}
			testid="chat-menu"
			preferredSide="down"
			onDismiss={onDismiss}
			menuClass="w-52 rounded-xl border bg-card p-1.5 font-ui text-xs shadow-xl"
		>
			<div role="menu" aria-label={chat.title} className="flex flex-col gap-0.5">
				<MenuRow icon={PencilIcon} onChoose={choose(onRename)}>
					Rename
				</MenuRow>
				<a
					role="menuitem"
					href={`/api/chats/${chat.id}/markdown`}
					download
					onClick={onDismiss}
					className={cn(ROW, "text-foreground hover:bg-accent focus-visible:bg-accent")}
				>
					<FileDownIcon className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
					<CapLabel>Save as text file</CapLabel>
				</a>
				<MenuRow icon={chat.archived ? ArchiveRestoreIcon : ArchiveIcon} onChoose={choose(onArchive)}>
					{chat.archived ? "Unarchive" : "Archive"}
				</MenuRow>
				<div className="mx-1 my-1 border-t border-border" aria-hidden="true" />
				<MenuRow icon={Trash2Icon} destructive testid="chat-menu-delete" onChoose={choose(onDelete)}>
					Delete
				</MenuRow>
			</div>
		</MenuShell>
	);
}

interface MenuRowProps {
	icon: LucideIcon;
	destructive?: boolean;
	testid?: string;
	onChoose: () => void;
	children: ReactNode;
}

function MenuRow({ icon: Icon, destructive = false, testid, onChoose, children }: MenuRowProps) {
	return (
		<button
			type="button"
			role="menuitem"
			data-testid={testid}
			onClick={onChoose}
			className={cn(
				ROW,
				destructive
					? "font-semibold text-miss hover:bg-miss-soft focus-visible:bg-miss-soft"
					: "text-foreground hover:bg-accent focus-visible:bg-accent",
			)}
		>
			<Icon className={cn("size-3.5 shrink-0", !destructive && "text-ink-3")} aria-hidden="true" />
			<CapLabel>{children}</CapLabel>
		</button>
	);
}
