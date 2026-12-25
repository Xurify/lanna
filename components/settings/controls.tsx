"use client";

import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDownIcon } from "lucide-react";
import { CapLabel } from "@/components/ui/cap-label";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const LONG_HINT = 64;

function Named({ label, hint }: { label: string; hint?: ReactNode }) {
	return (
		<>
			<span className="block font-ui text-sm font-medium text-foreground">{label}</span>
			{hint && <span className="mt-0.5 block text-xs leading-relaxed text-pretty text-ink-2">{hint}</span>}
		</>
	);
}

export function SettingsSection({
	title,
	hint,
	children,
	testid,
}: {
	title: string;
	hint?: string;
	children: ReactNode;
	testid?: string;
}) {
	return (
		<section data-testid={testid} className="flex flex-col gap-8 px-8 py-7 max-md:px-4 max-md:py-5">
			<header>
				<h2 className="font-ui text-2xl font-semibold tracking-[-0.025em] text-balance text-foreground">{title}</h2>
				{hint && <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-pretty text-ink-2">{hint}</p>}
			</header>
			{children}
		</section>
	);
}

export function SettingsGroup({
	label,
	hint,
	children,
	testid,
}: {
	label: string;
	hint?: ReactNode;
	children: ReactNode;
	testid?: string;
}) {
	const labelId = useId();
	return (
		<div role="group" aria-labelledby={labelId} data-testid={testid} className="flex flex-col gap-2">
			<div className="mb-1">
				<h3 id={labelId} className="font-ui text-sm font-semibold text-balance text-ink-2">
					{label}
				</h3>
				{hint && <div className="mt-0.5 text-xs leading-relaxed text-ink-2">{hint}</div>}
			</div>
			{children}
		</div>
	);
}

export function SettingsRow({
	label,
	hint,
	children,
	testid,
	dimmed,
	stack = typeof hint === "string" && hint.length > LONG_HINT,
}: {
	label: string;
	hint?: ReactNode;
	children: ReactNode;
	testid?: string;
	dimmed?: boolean;
	stack?: boolean;
}) {
	return (
		<div
			data-testid={testid}
			className={cn(
				"flex gap-3 rounded-lg bg-well px-4 py-3",
				stack ? "flex-col" : "items-center justify-between max-md:flex-wrap",
				dimmed && "opacity-40",
			)}
		>
			<div className={cn("min-w-0", !stack && "flex-1 max-md:basis-48")}>
				<Named label={label} hint={hint} />
			</div>
			<div className={stack ? "w-full" : "shrink-0"}>{children}</div>
		</div>
	);
}

export function SettingsDisclosure({
	label,
	hint,
	children,
	testid,
	defaultOpen = false,
}: {
	label: string;
	hint: string;
	children: ReactNode;
	testid?: string;
	defaultOpen?: boolean;
}) {
	const [open, setOpen] = useState(defaultOpen);
	const panelId = useId();
	return (
		<div data-testid={testid} className="rounded-lg bg-well">
			<button
				type="button"
				aria-expanded={open}
				aria-controls={panelId}
				data-testid={testid && `${testid}-toggle`}
				onClick={() => setOpen(!open)}
				className="flex w-full items-center justify-between gap-4 rounded-lg px-4 py-3 text-start outline-none transition-colors hover:bg-well-2 focus-visible:ring-2 focus-visible:ring-teal"
			>
				<span className="min-w-0">
					<Named label={label} hint={hint} />
				</span>
				<ChevronDownIcon
					aria-hidden
					className={cn("size-4 shrink-0 text-ink-3 transition-transform", open && "rotate-180")}
				/>
			</button>
			<div id={panelId} hidden={!open} className={cn(open && "flex flex-col gap-2 px-4 pt-1 pb-3")}>
				{open && children}
			</div>
		</div>
	);
}

export function SettingsSegmented<Value extends string | number>({
	options,
	value,
	onChange,
	ariaLabel,
	testid,
}: {
	options: readonly { value: Value; label: string; icon?: ReactNode }[];
	value: Value;
	onChange: (next: Value) => void;
	ariaLabel: string;
	testid: string;
}) {
	const chosen = options.findIndex((option) => option.value === value);
	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
		if (step === undefined) return;
		event.preventDefault();
		const next = (Math.max(chosen, 0) + step + options.length) % options.length;
		onChange(options[next]!.value);
		(event.currentTarget.children[next] as HTMLElement).focus();
	};
	return (
		<div
			role="radiogroup"
			aria-label={ariaLabel}
			data-testid={testid}
			onKeyDown={onKeyDown}
			className="q-segc shrink-0"
		>
			{options.map((option, index) => (
				<button
					key={option.value}
					type="button"
					role="radio"
					aria-checked={index === chosen}
					tabIndex={index === Math.max(chosen, 0) ? 0 : -1}
					data-testid={`${testid}-${option.value}`}
					onClick={() => onChange(option.value)}
					className={cn(
						"whitespace-nowrap",
						option.icon && "inline-flex items-center gap-1.5",
						index === chosen && "on",
					)}
				>
					{option.icon}
					{option.icon ? <CapLabel>{option.label}</CapLabel> : option.label}
				</button>
			))}
		</div>
	);
}

export function Toggle({
	checked,
	disabled,
	onChange,
	label,
	title,
	testid = `toggle-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
}: {
	checked: boolean;
	disabled?: boolean;
	onChange: (next: boolean) => void;
	label: string;
	title?: string;
	testid?: string;
}) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={checked}
			aria-label={label}
			title={title}
			disabled={disabled}
			data-testid={testid}
			onClick={() => onChange(!checked)}
			className={cn(
				"q-hit flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2 focus-visible:ring-offset-well disabled:opacity-50",
				checked ? "bg-teal" : "bg-line-2",
			)}
		>
			<span
				className={cn(
					"size-4 rounded-full bg-white shadow-sm transition-transform",
					checked && "translate-x-4 rtl:-translate-x-4",
				)}
			/>
		</button>
	);
}

export function CommitInput({
	value,
	placeholder,
	onCommit,
	ariaLabel,
	testid,
	type = "text",
}: {
	value: string;
	placeholder?: string;
	onCommit: (next: string) => void;
	ariaLabel: string;
	testid?: string;
	type?: "text" | "number";
}) {
	const [draft, setDraft] = useState<string | null>(null);
	return (
		<Input
			type={type}
			value={draft ?? value}
			placeholder={placeholder}
			aria-label={ariaLabel}
			data-testid={testid}
			className="w-44"
			onChange={(event) => setDraft(event.target.value)}
			onBlur={() => {
				setDraft(null);
				if (draft !== null && draft.trim() !== value) onCommit(draft.trim());
			}}
			onKeyDown={(event) => {
				if (event.key === "Enter") event.currentTarget.blur();
				if (event.key !== "Escape" || draft === null) return;
				event.stopPropagation();
				setDraft(null);
			}}
		/>
	);
}
