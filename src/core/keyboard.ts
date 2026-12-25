export type KeyAction =
	| "toggle-dictation"
	| "toggle-sidebar"
	| "sessions-search"
	| "new-session"
	| "rename-session"
	| "cheat-sheet"
	| "find"
	| "open-settings";

interface Shortcut {
	id: KeyAction;
	label: string;
	where: "anywhere" | "chat";
	keys: string;
}

export const SHORTCUTS: readonly Shortcut[] = [
	{ id: "new-session", label: "New chat", where: "anywhere", keys: "mod+n" },
	{ id: "sessions-search", label: "Search chats", where: "anywhere", keys: "mod+shift+f" },
	{ id: "find", label: "Find on this page", where: "anywhere", keys: "mod+f" },
	{ id: "toggle-dictation", label: "Start or stop dictation", where: "anywhere", keys: "mod+d" },
	{ id: "toggle-sidebar", label: "Open or close the sidebar", where: "anywhere", keys: "mod+b" },
	{ id: "open-settings", label: "Settings", where: "anywhere", keys: "mod+," },
	{ id: "cheat-sheet", label: "This list of shortcuts", where: "anywhere", keys: "?" },
	{ id: "rename-session", label: "Rename the chat", where: "chat", keys: "f2" },
];

const STORAGE_KEY = "lanna:keymap";

type OwnShortcuts = Partial<Record<KeyAction, string>>;

export function ownShortcuts(): OwnShortcuts {
	try {
		return (JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as OwnShortcuts | null) ?? {};
	} catch {
		return {};
	}
}

export function saveOwnShortcuts(shortcuts: OwnShortcuts): void {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(shortcuts));
	} catch {}
}

export function keysFor(action: KeyAction): string {
	return ownShortcuts()[action] ?? SHORTCUTS.find((shortcut) => shortcut.id === action)!.keys;
}

export function pressedKeys(event: KeyboardEvent): string {
	const command = event.metaKey || event.ctrlKey;
	const key = event.key.toLowerCase();
	// KeyboardEvent.key already includes Shift for printable characters, such as "?" for Shift+/.
	if (key.length === 1 && !command && !event.altKey) return key;
	return [command && "mod", event.altKey && "alt", event.shiftKey && "shift", key].filter(Boolean).join("+");
}

export function actionPressed(event: KeyboardEvent): KeyAction | undefined {
	const keys = pressedKeys(event);
	return SHORTCUTS.find((shortcut) => keysFor(shortcut.id) === keys)?.id;
}

export function kbdEventForAction(action: KeyAction): string {
	return `lanna:kbd-${action}`;
}

const TYPED_INTO = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";

export function typingInField(event: KeyboardEvent): boolean {
	return event.target instanceof Element && event.target.closest(TYPED_INTO) !== null;
}

const MAC_GLYPHS = { mod: "⌘", alt: "⌥", shift: "⇧" };
const KEY_NAMES: Record<string, string> = {
	mod: "Ctrl",
	alt: "Alt",
	shift: "Shift",
	arrowup: "↑",
	arrowdown: "↓",
	arrowleft: "←",
	arrowright: "→",
	enter: "↵",
	tab: "⇥",
	escape: "Esc",
	space: "Space",
	" ": "Space",
};

export function showKeys(keys: string): string {
	const onMac = typeof navigator !== "undefined" && /mac/i.test(navigator.platform);
	const names: Record<string, string> = onMac ? { ...KEY_NAMES, ...MAC_GLYPHS } : KEY_NAMES;
	return keys
		.split("+")
		.map((key) => names[key] ?? key.toUpperCase())
		.join(onMac ? "" : "+");
}
