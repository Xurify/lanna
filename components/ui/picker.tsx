"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { MenuShell } from "@/components/menu-shell";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { belongsToLayoutAccent, findItems } from "@/src/core";

interface PickerProps<Item> {
	label: string;
	items: readonly Item[] | undefined;
	idOf: (item: Item) => string;
	chosenId?: string;
	onPick: (item: Item) => void;
	trigger: ReactNode;
	children: (item: Item) => ReactNode;
	search?: { placeholder: string; textsOf: (item: Item) => readonly string[] };
	empty?: string;
	disabled?: boolean;
	className?: string;
	menuClass?: string;
	testid: string;
}

export function Picker<Item>({ trigger, label, disabled, className, menuClass, testid, ...list }: PickerProps<Item>) {
	const [open, setOpen] = useState(false);
	const triggerRef = useRef<HTMLButtonElement>(null);
	return (
		<>
			<button
				ref={triggerRef}
				type="button"
				aria-label={label}
				aria-haspopup="listbox"
				aria-expanded={open}
				disabled={disabled}
				data-testid={testid}
				onClick={() => setOpen(!open)}
				className={cn(
					"q-hit flex h-9 min-w-0 items-center gap-2 rounded-md bg-card ps-3 pe-2.5 font-ui text-sm text-foreground outline-none ring-1 ring-line-2 transition-colors hover:bg-well focus-visible:ring-2 focus-visible:ring-teal disabled:pointer-events-none disabled:opacity-50",
					className,
				)}
			>
				<span className="cap-center min-w-0 flex-1 overflow-x-clip text-start text-ellipsis whitespace-nowrap">
					{trigger}
				</span>
				<ChevronDownIcon
					aria-hidden
					className={cn("size-4 shrink-0 text-ink-3 transition-transform", open && "rotate-180")}
				/>
			</button>
			{open && (
				<MenuShell
					anchorRef={triggerRef}
					testid={`${testid}-menu`}
					preferredSide="down"
					align="left"
					matchAnchorWidth={menuClass === undefined}
					onDismiss={() => setOpen(false)}
					menuClass={cn("flex flex-col gap-1 rounded-lg bg-card p-1.5 shadow-raise-hi", menuClass)}
				>
					<PickerList
						{...list}
						label={label}
						onPick={(item) => {
							setOpen(false);
							list.onPick(item);
							triggerRef.current?.focus();
						}}
					/>
				</MenuShell>
			)}
		</>
	);
}

function PickerList<Item>({
	label,
	items,
	idOf,
	chosenId,
	onPick,
	children,
	search,
	empty = "Nothing matches.",
}: Omit<PickerProps<Item>, "trigger" | "testid">) {
	const [query, setQuery] = useState("");
	const [active, setActive] = useState(0);
	const listId = useId();
	const listRef = useRef<HTMLUListElement>(null);
	const found = search && query ? findItems(items ?? [], query, search.textsOf) : (items ?? []);

	useEffect(() => {
		listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
	}, [active]);

	const onSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
		if (belongsToLayoutAccent(event.nativeEvent)) return;
		const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
		const chosen = found[active];
		if (step !== undefined) setActive(Math.max(0, Math.min(found.length - 1, active + step)));
		else if (event.key === "Enter" && chosen !== undefined) onPick(chosen);
		else return;
		event.preventDefault();
		event.stopPropagation();
	};

	return (
		<>
			{search && (
				<Input
					role="combobox"
					aria-label={search.placeholder}
					aria-expanded
					aria-controls={listId}
					aria-activedescendant={found[active] === undefined ? undefined : `${listId}-${active}`}
					autoComplete="off"
					value={query}
					placeholder={search.placeholder}
					data-testid="picker-search"
					onChange={(event) => {
						setQuery(event.target.value);
						setActive(0);
					}}
					onKeyDown={onSearchKey}
				/>
			)}
			{found.length === 0 && (
				<p className="px-2 py-3 text-center text-sm text-pretty text-ink-2">{items ? empty : "Loading…"}</p>
			)}
			<ul
				ref={listRef}
				id={listId}
				role="listbox"
				aria-label={label}
				className="flex max-h-72 flex-col overflow-y-auto"
			>
				{found.map((item, index) => {
					const id = idOf(item);
					return (
						<li key={id} role="presentation">
							<button
								type="button"
								role="option"
								id={`${listId}-${index}`}
								aria-selected={id === chosenId}
								data-testid={`picker-option-${id}`}
								onClick={() => onPick(item)}
								className={cn(
									"flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-start font-ui text-sm text-foreground outline-none transition-colors hover:bg-well focus-visible:bg-well pointer-coarse:min-h-11",
									search && index === active && "bg-well",
								)}
							>
								<span className="min-w-0 flex-1">{children(item)}</span>
								{id === chosenId && <CheckIcon aria-hidden className="size-4 shrink-0 text-teal" />}
							</button>
						</li>
					);
				})}
			</ul>
		</>
	);
}
