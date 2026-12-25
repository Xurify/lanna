import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import {
	ArchiveIcon,
	ArchiveRestoreIcon,
	ChevronLeftIcon,
	ListChecksIcon,
	PlusIcon,
	SearchIcon,
	Trash2Icon,
	XIcon,
	type LucideIcon,
} from "lucide-react";
import { ChatMenu } from "@/components/app/chat-menu";
import { ChatRow, RenameChatRow } from "@/components/app/chat-row";
import { ResizeHandle } from "@/components/app/resize-handle";
import { useChatList } from "@/components/app/use-chat-list";
import { useChatSelection } from "@/components/app/use-chat-selection";
import { useSidebar } from "@/components/sidebar";
import { Button } from "@/components/ui/button";
import { CapLabel } from "@/components/ui/cap-label";
import { Hint } from "@/components/ui/hint";
import { Input } from "@/components/ui/input";
import { rememberInCookie } from "@/lib/remember";
import { CHATS_HEIGHT_COOKIE, CHATS_MIN_HEIGHT } from "@/lib/sidebar-size";
import { belongsToLayoutAccent, findItems, kbdEventForAction, type ChatListItem, type KeyAction } from "@/src/core";

const DeleteChatsDialog = dynamic(
	() => import("@/components/delete-chats-dialog").then((module) => module.DeleteChatsDialog),
	{ ssr: false },
);

const LEAST_NAV_HEIGHT = 48;

export function ChatsSection({ visible, navRef }: { visible: boolean; navRef: RefObject<HTMLElement | null> }) {
	const { chats, rename, archive, forget, deleted, undoDelete } = useChatList(visible);
	const { toggle, chatsHeight, setChatsHeight } = useSidebar();
	const router = useRouter();
	const pathname = usePathname();
	const [query, setQuery] = useState<string | null>(null);
	const [highlighted, setHighlighted] = useState<string | null>(null);
	const [archiveOpen, setArchiveOpen] = useState(false);
	const [menuFor, setMenuFor] = useState<ChatListItem | null>(null);
	const [renaming, setRenaming] = useState<string | null>(null);
	const [doomed, setDoomed] = useState<ChatListItem[]>([]);
	const sectionRef = useRef<HTMLElement>(null);
	const menuAnchorRef = useRef<HTMLElement>(null);

	const archivedCount = chats?.filter((chat) => chat.archived).length ?? 0;
	const inArchive = archiveOpen && archivedCount > 0;
	const search = query?.trim() ?? "";
	const listed = useMemo(
		() =>
			findItems(
				(chats ?? []).filter((chat) => chat.archived === inArchive),
				search,
				(chat) => [chat.title],
			),
		[chats, inArchive, search],
	);
	const selection = useChatSelection(listed, doomed.length > 0);

	useEffect(() => {
		const pressed = kbdEventForAction("sessions-search");
		const openSearch = () => {
			if (!visible) toggle();
			setQuery((typed) => typed ?? "");
		};
		window.addEventListener(pressed, openSearch);
		return () => window.removeEventListener(pressed, openSearch);
	}, [visible, toggle]);

	const openChat = (event: MouseEvent, chat: ChatListItem) => {
		if (selection.tookClick(event, chat)) return;
		setHighlighted(null);
		router.push(`/chat/${chat.id}`);
	};
	const closeSearch = () => {
		setQuery(null);
		setHighlighted(null);
	};
	const moveHighlight = (by: 1 | -1) => {
		const from = listed.findIndex((chat) => chat.id === highlighted);
		const to = from === -1 ? (by === 1 ? 0 : listed.length - 1) : (from + by + listed.length) % listed.length;
		setHighlighted(listed[to]?.id ?? null);
	};
	const openHighlighted = () => {
		const target = listed.find((chat) => chat.id === highlighted) ?? listed[0];
		if (!target) return;
		setHighlighted(null);
		router.push(`/chat/${target.id}`);
	};
	const heightNow = () => Math.round(sectionRef.current?.offsetHeight ?? chatsHeight);

	return (
		<section
			ref={sectionRef}
			aria-label="Chats"
			style={chatsHeight ? { minHeight: `max(${CHATS_MIN_HEIGHT}px, min(${chatsHeight}px, 100% - 10rem))` } : undefined}
			className="relative mx-3 mt-2 flex min-h-52 shrink-0 flex-1 flex-col border-t border-border pt-3"
		>
			<ResizeHandle
				axis="y"
				label="Chats height"
				testid="chats-resizer"
				value={chatsHeight}
				min={CHATS_MIN_HEIGHT}
				measure={heightNow}
				limit={(pixels) => {
					const spare = Math.max(0, (navRef.current?.clientHeight ?? 0) - LEAST_NAV_HEIGHT);
					return Math.max(CHATS_MIN_HEIGHT, Math.min(pixels, heightNow() + spare));
				}}
				onResize={setChatsHeight}
				onSettle={(pixels) => rememberInCookie(CHATS_HEIGHT_COOKIE, pixels)}
				onReset={() => {
					setChatsHeight(0);
					rememberInCookie(CHATS_HEIGHT_COOKIE, null);
				}}
				className="inset-x-0 -top-1 h-2 rounded-full"
			/>
			<div className="flex h-8 items-center gap-1">
				{query !== null ? (
					<ChatSearch
						query={query}
						onQuery={(typed) => {
							setQuery(typed);
							setHighlighted(null);
						}}
						onMove={moveHighlight}
						onOpen={openHighlighted}
						onClose={closeSearch}
					/>
				) : (
					<>
						{inArchive ? (
							<button
								type="button"
								onClick={() => setArchiveOpen(false)}
								className="-ms-1 flex h-8 items-center gap-1 rounded-lg pe-2 ps-1 text-xs font-bold text-ink-3 transition-colors hover:bg-accent hover:text-foreground"
							>
								<ChevronLeftIcon className="size-3.5" aria-hidden="true" />
								<CapLabel>Archived</CapLabel>
							</button>
						) : (
							<h2 className="px-2.5 text-xs font-bold text-ink-3">Chats</h2>
						)}
						<span className="flex-1" />
						<HeaderButton
							icon={ListChecksIcon}
							label={selection.selecting ? "Done selecting" : "Select chats"}
							pressed={selection.selecting}
							onClick={selection.selecting ? selection.stop : selection.start}
						/>
						<HeaderButton
							icon={SearchIcon}
							label="Search chats"
							action="sessions-search"
							onClick={() => setQuery("")}
						/>
					</>
				)}
				<HeaderButton icon={PlusIcon} label="New chat" action="new-session" onClick={() => router.push("/chat/new")} />
			</div>
			{selection.selecting && (
				<div className="mt-1.5 flex h-8 items-center gap-1 ps-2.5">
					<span className="text-xs font-bold tabular-nums text-foreground" aria-live="polite">
						{selection.chats.length} selected
					</span>
					<Button variant="ghost" size="xs" onClick={selection.toggleAll} className="ms-auto text-ink-3">
						{selection.all ? "Clear" : "Select all"}
					</Button>
				</div>
			)}
			<div className="-mx-1 mt-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1 pt-px pb-2">
				{chats === null && <LoadingRows />}
				{chats !== null && listed.length === 0 && (
					<p className="px-2.5 py-2 text-xs text-ink-3">
						{search ? `No chats match “${search}”.` : "Your chats with the tutor show up here."}
					</p>
				)}
				{listed.map((chat) =>
					renaming === chat.id ? (
						<RenameChatRow
							key={chat.id}
							chat={chat}
							onRename={(title) => {
								setRenaming(null);
								void rename(chat.id, title);
							}}
							onCancel={() => setRenaming(null)}
						/>
					) : (
						<ChatRow
							key={chat.id}
							chat={chat}
							current={pathname === `/chat/${chat.id}`}
							highlighted={highlighted === chat.id}
							selecting={selection.selecting}
							selected={selection.has(chat)}
							onOpen={(event) => openChat(event, chat)}
							onMenu={(row) => {
								menuAnchorRef.current = row;
								setMenuFor(chat);
							}}
						/>
					),
				)}
				{!inArchive && archivedCount > 0 && !search && (
					<button
						type="button"
						onClick={() => setArchiveOpen(true)}
						className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-ink-3 transition-colors hover:bg-accent hover:text-foreground"
					>
						<ArchiveIcon className="size-3.5" aria-hidden="true" />
						<CapLabel>Archived</CapLabel>
						<CapLabel className="ms-auto tabular-nums">{archivedCount}</CapLabel>
					</button>
				)}
			</div>
			{deleted.length > 0 && !selection.selecting && (
				<div
					role="status"
					data-testid="chats-deleted"
					className="flex items-center gap-2 ps-2.5 pt-2 pb-3 text-xs text-ink-2"
				>
					{deleted.length === 1 ? "Chat deleted" : `${deleted.length} chats deleted`}
					<Button variant="ghost" size="xs" onClick={() => void undoDelete()} className="ms-auto text-teal-2">
						Undo
					</Button>
				</div>
			)}
			{selection.selecting && (
				<div className="flex gap-1.5 pt-3 pb-4">
					<Button
						variant="secondary"
						disabled={selection.chats.length === 0}
						onClick={() => {
							void archive(
								selection.chats.map((chat) => chat.id),
								!inArchive,
							);
							selection.stop();
						}}
						className="min-w-0 flex-1"
					>
						{inArchive ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
						{inArchive ? "Unarchive" : "Archive"}
					</Button>
					<Button
						variant="destructive-soft"
						disabled={selection.chats.length === 0}
						onClick={() => setDoomed(selection.chats)}
						className="min-w-0 flex-1"
					>
						<Trash2Icon />
						Delete
					</Button>
				</div>
			)}
			{menuFor && (
				<ChatMenu
					key={menuFor.id}
					chat={menuFor}
					anchorRef={menuAnchorRef}
					onDismiss={() => setMenuFor(null)}
					onRename={() => setRenaming(menuFor.id)}
					onArchive={() => void archive([menuFor.id], !menuFor.archived)}
					onDelete={() => setDoomed([menuFor])}
				/>
			)}
			{doomed.length > 0 && <DeleteChatsDialog chats={doomed} onClose={() => setDoomed([])} onDeleted={forget} />}
		</section>
	);
}

interface ChatSearchProps {
	query: string;
	onQuery: (query: string) => void;
	onMove: (by: 1 | -1) => void;
	onOpen: () => void;
	onClose: () => void;
}

function ChatSearch({ query, onQuery, onMove, onOpen, onClose }: ChatSearchProps) {
	const keys: Record<string, () => void> = {
		ArrowDown: () => onMove(1),
		ArrowUp: () => onMove(-1),
		Enter: onOpen,
		Escape: onClose,
	};
	return (
		<span className="relative flex-1">
			<SearchIcon
				className="pointer-events-none absolute top-1/2 inset-s-2.5 size-3.5 -translate-y-1/2 text-ink-3"
				aria-hidden="true"
			/>
			<Input
				autoFocus
				value={query}
				onChange={(event) => onQuery(event.target.value)}
				onBlur={() => {
					if (query.trim() === "") onClose();
				}}
				onKeyDown={(event) => {
					if (belongsToLayoutAccent(event.nativeEvent)) return;
					const pressed = keys[event.key];
					if (!pressed) return;
					event.preventDefault();
					event.stopPropagation();
					pressed();
				}}
				placeholder="Search chats"
				aria-label="Search chats"
				data-testid="chat-search"
				className="h-8 rounded-lg border-0 bg-card px-8 text-sm shadow-none pointer-coarse:text-base"
			/>
			<button
				type="button"
				aria-label="Close search"
				onClick={onClose}
				className="q-hit absolute top-1/2 inset-e-1 grid size-6 -translate-y-1/2 place-items-center rounded-md text-ink-3 transition-colors hover:bg-accent hover:text-foreground"
			>
				<XIcon className="size-3.5" />
			</button>
		</span>
	);
}

interface HeaderButtonProps {
	icon: LucideIcon;
	label: string;
	action?: KeyAction;
	pressed?: boolean;
	onClick: () => void;
}

function HeaderButton({ icon: Icon, label, action, pressed, onClick }: HeaderButtonProps): ReactNode {
	return (
		<Hint label={label} action={action} side="bottom">
			<Button
				variant="ghost"
				size="icon-sm"
				aria-label={label}
				aria-pressed={pressed}
				onClick={onClick}
				className="shrink-0 rounded-lg text-ink-3 aria-pressed:bg-accent aria-pressed:text-foreground"
			>
				<Icon className="size-4" />
			</Button>
		</Hint>
	);
}

function LoadingRows() {
	return (
		<div role="status" aria-busy="true" aria-label="Loading chats">
			{[0, 1, 2].map((row) => (
				<div key={row} className="flex animate-pulse flex-col gap-1.5 px-2.5 py-2">
					<span className="h-3.5 w-3/4 rounded bg-accent" />
					<span className="h-2.5 w-1/4 rounded bg-accent/60" />
				</div>
			))}
		</div>
	);
}
