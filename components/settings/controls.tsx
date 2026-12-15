"use client";

import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { CapLabel } from "@/components/ui/cap-label";

export function SettingsSection({
	title,
	hint,
	children,
	testid,
}: {
	title: string;
	hint?: string;
	children: React.ReactNode;
	testid?: string;
}) {
	return (
		<section data-testid={testid} className="px-8 py-7 max-md:px-4 max-md:py-5">
			<div className="mb-7 flex flex-col gap-1.5 border-b border-border pb-5">
				<h2 className="font-ui text-xl font-semibold tracking-[-0.02em] text-foreground">{title}</h2>
				{hint && <p className="text-sm leading-relaxed text-muted-foreground">{hint}</p>}
			</div>
			<div className="flex flex-col gap-8">{children}</div>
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
	hint?: React.ReactNode;
	children: React.ReactNode;
	testid?: string;
}) {
	return (
		<div data-testid={testid} className="flex flex-col gap-3">
			<div className="flex flex-col gap-0.5">
				<p className="font-ui text-sm font-semibold text-ink-2">{label}</p>
				{hint && <div className="text-xs leading-relaxed text-muted-foreground">{hint}</div>}
			</div>
			<div className="flex flex-col gap-2">{children}</div>
		</div>
	);
}

export function SettingsRow({
	label,
	hint,
	children,
	testid,
	dimmed,
	stack,
}: {
	label: string;
	hint?: ReactNode;
	children: React.ReactNode;
	testid?: string;
	dimmed?: boolean;
	stack?: boolean;
}) {
	const stacked = stack ?? (typeof hint === "string" ? hint.length > 64 : false);
	return (
		<div
			data-testid={testid}
			className={cn(
				"flex rounded-lg bg-well px-4 py-3",
				stacked ? "flex-col gap-3" : "items-center justify-between gap-4 max-md:flex-wrap max-md:gap-y-3",
				dimmed && "opacity-40",
			)}
		>
			<span className={cn("min-w-0 flex-1", !stacked && "max-md:basis-48")}>
				<span className="block font-ui text-sm font-medium text-foreground">{label}</span>
				{hint && <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{hint}</span>}
			</span>
			<div className={stacked ? "w-full" : "shrink-0"}>{children}</div>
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
	children: React.ReactNode;
	testid?: string;
	defaultOpen?: boolean;
}) {
	const [open, setOpen] = useState(defaultOpen);
	const panelId = useId();
	return (
		<div data-testid={testid} className="rounded-lg bg-well px-4 py-3">
			<button
				type="button"
				aria-expanded={open}
				aria-controls={open ? panelId : undefined}
				data-testid={testid ? `${testid}-toggle` : undefined}
				onClick={() => setOpen((v) => !v)}
				className="group flex w-full cursor-pointer items-center justify-between gap-4 text-left"
			>
				<span className="flex min-w-0 flex-col gap-0.5">
					<span className="font-ui text-sm font-medium text-foreground transition-colors group-hover:text-teal-2">
						{label}
					</span>
					<span className="text-xs leading-relaxed text-muted-foreground">{hint}</span>
				</span>
				<span className="shrink-0 rounded-md bg-card px-3 py-1.5 text-xs font-medium text-ink-2 ring-1 ring-line-2 transition-colors group-hover:bg-card-2">
					{open ? "Hide" : "Show"}
				</span>
			</button>
			{open && (
				<div id={panelId} className="mt-3 flex flex-col gap-2 border-t border-border pt-3">
					{children}
				</div>
			)}
		</div>
	);
}

export function SettingsSegmented<T extends string | number>({
	options,
	value,
	onChange,
	ariaLabel,
	testid,
}: {
	options: readonly { value: T; label: string; icon?: ReactNode }[];
	value: T;
	onChange: (next: T) => void;
	ariaLabel: string;
	testid: string;
}) {
	return (
		<div role="radiogroup" aria-label={ariaLabel} data-testid={testid} className="q-segc shrink-0">
			{options.map((o) => {
				const active = o.value === value;
				return (
					<button
						key={String(o.value)}
						type="button"
						role="radio"
						aria-checked={active}
						data-testid={`${testid}-${o.value}`}
						onClick={() => onChange(o.value)}
						className={cn("whitespace-nowrap", o.icon && "inline-flex items-center gap-1.5", active && "on")}
					>
						{o.icon}
						{o.icon ? <CapLabel>{o.label}</CapLabel> : o.label}
					</button>
				);
			})}
		</div>
	);
}

export function Toggle({
	checked,
	disabled,
	onChange,
	label,
	discIcon,
	title,
	testid,
}: {
	checked: boolean;
	disabled?: boolean;
	onChange: (next: boolean) => void;
	label: string;
	discIcon?: ReactNode;
	title?: string;
	testid?: string;
}) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={checked}
			aria-label={label}
			{...(title ? { title } : {})}
			disabled={disabled}
			data-testid={testid ?? `toggle-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
			onClick={() => onChange(!checked)}
			className={cn(
				"relative h-5 w-9 shrink-0 rounded-full border transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
				checked ? "border-transparent bg-teal" : "border-transparent bg-line-2",
				disabled && "cursor-not-allowed opacity-50",
			)}
		>
			{discIcon ? (
				<span
					className={cn(
						"absolute left-px top-px flex size-4 items-center justify-center rounded-full transition-transform",
						checked ? "translate-x-4 text-white" : "translate-x-0 text-muted-foreground",
					)}
				>
					{discIcon}
				</span>
			) : (
				<span
					className={cn(
						"absolute left-px top-px size-4 rounded-full shadow-sm transition-transform",
						"bg-white",
						checked ? "translate-x-4" : "translate-x-0",
					)}
				/>
			)}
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
	const [draft, setDraft] = useState(value);
	const [editing, setEditing] = useState(false);
	return (
		<input
			type={type}
			value={editing ? draft : value}
			placeholder={placeholder}
			aria-label={ariaLabel}
			data-testid={testid}
			onChange={(e) => {
				setEditing(true);
				setDraft(e.target.value);
			}}
			onBlur={() => {
				if (!editing) return;
				setEditing(false);
				const next = draft.trim();
				if (next !== value) onCommit(next);
			}}
			onKeyDown={(event) => {
				if (event.key === "Enter") event.currentTarget.blur();
				if (event.key === "Escape") {
					event.stopPropagation();
					setEditing(false);
					event.currentTarget.blur();
				}
			}}
			className="h-9 w-44 rounded-md bg-card px-3 font-ui text-sm text-foreground outline-hidden ring-1 ring-line-2 placeholder:text-ink-4 transition-shadow focus:ring-2 focus:ring-teal"
		/>
	);
}
