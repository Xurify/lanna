"use client";

import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import { ChevronDownIcon, ChevronUpIcon, SearchIcon, XIcon } from "lucide-react";
import { findInPieces, kbdEventForAction } from "@/src/core";

const ALL = "lanna-find";
const CURRENT = "lanna-find-current";
const LINE = "p, li, h1, h2, h3, h4, h5, h6, td, th, pre, figcaption, blockquote";
const NOT_TEXT = "script, style, textarea, svg, button svg, .sr-only, [data-lanna-menu]";

// Tailwind 4 refuses to parse ::highlight(), so these two rules cannot live in globals.css.
const HIGHLIGHT_STYLE = `
::highlight(${ALL}) { background-color: color-mix(in oklab, var(--primary) 22%, transparent); }
::highlight(${CURRENT}) { background-color: var(--primary); color: var(--primary-foreground); }`;

const ICON_BUTTON =
	"q-hit flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-well hover:text-foreground disabled:text-ink-4 disabled:hover:bg-transparent";

function matchesIn(page: Element, query: string): Range[] {
	const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT, (node) => {
		const parent = node.parentElement;
		return parent && !parent.closest(NOT_TEXT) && parent.checkVisibility()
			? NodeFilter.FILTER_ACCEPT
			: NodeFilter.FILTER_REJECT;
	});
	const nodes: Text[] = [];
	while (walker.nextNode()) nodes.push(walker.currentNode as Text);
	const lines = new Map<Element, number>();
	const lineOf = (node: Text) => {
		const line = node.parentElement!.closest(LINE) ?? node.parentElement!;
		if (!lines.has(line)) lines.set(line, lines.size);
		return lines.get(line)!;
	};
	return findInPieces(
		nodes.map((node) => ({ text: node.data, line: lineOf(node) })),
		query,
	).map(({ from, to }) => {
		const range = document.createRange();
		range.setStart(nodes[from.piece]!, from.offset);
		range.setEnd(nodes[to.piece]!, to.offset);
		return range;
	});
}

function mark(matches: readonly Range[], current: Range | undefined): void {
	if (!("highlights" in CSS)) return;
	const all = new Highlight();
	for (const match of matches) all.add(match);
	const one = current ? new Highlight(current) : new Highlight();
	one.priority = 1;
	CSS.highlights.set(ALL, all);
	CSS.highlights.set(CURRENT, one);
}

function unmark(): void {
	if (!("highlights" in CSS)) return;
	CSS.highlights.delete(ALL);
	CSS.highlights.delete(CURRENT);
}

interface FindInChatProps {
	pageRef: RefObject<HTMLElement | null>;
	stopFollowing: () => void;
}

export function FindInChat(props: FindInChatProps) {
	const [open, setOpen] = useState(false);
	useEffect(() => {
		const onFind = () => {
			if (!document.querySelector('[role="dialog"], dialog[open]')) setOpen(true);
		};
		window.addEventListener(kbdEventForAction("find"), onFind);
		return () => window.removeEventListener(kbdEventForAction("find"), onFind);
	}, []);
	return open ? <FindBar {...props} onClose={() => setOpen(false)} /> : null;
}

function FindBar({ pageRef, stopFollowing, onClose }: FindInChatProps & { onClose: () => void }) {
	const [query, setQuery] = useState("");
	const [count, setCount] = useState(0);
	const [position, setPosition] = useState(0);
	const matchesRef = useRef<Range[]>([]);

	const show = (next: number, options: { scroll: boolean }) => {
		const matches = matchesRef.current;
		const wrapped = matches.length === 0 ? 0 : (next + matches.length) % matches.length;
		const current = matches[wrapped];
		setCount(matches.length);
		setPosition(wrapped);
		mark(matches, current);
		if (!current || !options.scroll) return;
		stopFollowing();
		current.startContainer.parentElement?.scrollIntoView({ block: "center" });
	};

	const search = (text: string) => {
		setQuery(text);
		matchesRef.current = pageRef.current ? matchesIn(pageRef.current, text) : [];
		show(0, { scroll: true });
	};

	const searchAgain = useEffectEvent(() => {
		matchesRef.current = pageRef.current ? matchesIn(pageRef.current, query) : [];
		show(Math.min(position, Math.max(0, matchesRef.current.length - 1)), { scroll: false });
	});

	useEffect(() => {
		const page = pageRef.current;
		if (!page) return;
		const observer = new MutationObserver(() => searchAgain());
		observer.observe(page, { subtree: true, childList: true, characterData: true });
		return () => {
			observer.disconnect();
			unmark();
		};
	}, [pageRef]);

	useEffect(() => {
		const before = document.activeElement;
		return () => {
			if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
		};
	}, []);

	const step = (direction: 1 | -1) => show(position + direction, { scroll: true });

	return (
		<div
			role="search"
			aria-label="Find in this chat"
			data-testid="find-in-chat"
			className="lanna-no-drag mx-auto flex h-12 w-full max-w-2xl shrink-0 items-center gap-1 px-6"
			onKeyDown={(event) => {
				if (event.nativeEvent.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
				if (event.key === "Enter" && event.target instanceof HTMLButtonElement) return;
				event.preventDefault();
				event.stopPropagation();
				if (event.key === "Escape") onClose();
				else step(event.shiftKey ? -1 : 1);
			}}
		>
			<style>{HIGHLIGHT_STYLE}</style>
			<SearchIcon className="size-4 shrink-0 text-ink-3" aria-hidden />
			<input
				autoFocus
				aria-label="Find in this chat"
				placeholder="Find a word, with or without accents"
				value={query}
				onChange={(event) => search(event.target.value)}
				spellCheck={false}
				className="lanna-input h-9 min-w-0 flex-1 bg-transparent px-2 font-ui text-sm outline-none placeholder:text-ink-3"
			/>
			<output
				aria-live="polite"
				data-testid="find-count"
				className="shrink-0 px-2 font-ui text-xs text-ink-3 tabular-nums"
			>
				{query.trim() && (count > 0 ? `${position + 1} of ${count}` : "Not in this chat")}
			</output>
			<button
				type="button"
				aria-label="Previous match"
				className={ICON_BUTTON}
				disabled={count === 0}
				onClick={() => step(-1)}
			>
				<ChevronUpIcon className="size-4" aria-hidden />
			</button>
			<button
				type="button"
				aria-label="Next match"
				className={ICON_BUTTON}
				disabled={count === 0}
				onClick={() => step(1)}
			>
				<ChevronDownIcon className="size-4" aria-hidden />
			</button>
			<button type="button" aria-label="Close" className={ICON_BUTTON} onClick={onClose}>
				<XIcon className="size-4" aria-hidden />
			</button>
		</div>
	);
}
