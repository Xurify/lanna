"use client";

import { useState, type ReactNode } from "react";
import { ExternalLinkIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { KeyStatus } from "@/src/core";
import { CommitInput, Toggle } from "./controls.tsx";
import { KeyEditor } from "./key-editor.tsx";
import { ProviderIcon } from "./provider-icons.tsx";
import type { useKeys } from "./use-keys.ts";

type KeyActions = Pick<ReturnType<typeof useKeys>, "save" | "remove" | "enable">;

interface KeyRowProps {
	name: string;
	icon: string;
	status: KeyStatus;
	problem: string | undefined;
	actions: KeyActions;
	editing: boolean;
	onEdit: (editing: boolean) => void;
}

const DAY = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" });

function whereFrom({ source, savedAt, disabled }: KeyStatus): string {
	if (source === "env") return "Set outside Lanna, in the environment";
	if (disabled) return "Kept, but switched off";
	return savedAt ? `Saved ${DAY.format(new Date(savedAt))}` : "Saved";
}

function Row({ children, problem, testid }: { children: ReactNode; problem: string | undefined; testid: string }) {
	return (
		<div className="flex flex-col gap-3 rounded-lg bg-well px-4 py-3" data-testid={testid}>
			{children}
			{problem && (
				<p role="alert" className="text-xs text-pretty text-miss" data-testid={`${testid}-error`}>
					{problem}
				</p>
			)}
		</div>
	);
}

function DeleteKey({ name, onDelete }: { name: string; onDelete: () => void }) {
	const [asking, setAsking] = useState(false);
	if (!asking)
		return (
			<Button variant="ghost" size="sm" onClick={() => setAsking(true)}>
				Delete
			</Button>
		);
	return (
		<span className="flex items-center gap-2">
			<Button variant="destructive" size="sm" autoFocus aria-label={`Delete the ${name} key`} onClick={onDelete}>
				Delete it
			</Button>
			<Button variant="ghost" size="sm" onClick={() => setAsking(false)}>
				Keep
			</Button>
		</span>
	);
}

export function KeyRow({ name, icon, status, problem, actions, editing, onEdit }: KeyRowProps) {
	const { id, info, present, masked, source, disabled } = status;
	const testid = `key-${id.toLowerCase()}`;
	const editable = source !== "env";
	return (
		<Row problem={problem} testid={testid}>
			<div className="flex items-center gap-3 max-sm:flex-wrap">
				<ProviderIcon provider={icon} className="size-5" />
				<div className={cn("min-w-0 flex-1", disabled && "opacity-60")}>
					<p className="font-ui text-sm font-medium text-pretty text-foreground">{name}</p>
					{present && (
						<p className="text-xs text-pretty text-ink-2" data-testid={`${testid}-status`}>
							<span className="font-mono">{masked?.replace(/ \(.*/, "")}</span> · {whereFrom(status)}
						</p>
					)}
				</div>
				{!editing && (
					<div className="flex shrink-0 items-center gap-2">
						{info && !present && (
							<Button asChild variant="ghost" size="sm">
								<a href={info.docsUrl} target="_blank" rel="noreferrer">
									Get a key
									<ExternalLinkIcon aria-hidden />
								</a>
							</Button>
						)}
						{editable && present && <DeleteKey name={name} onDelete={() => void actions.remove(id)} />}
						{editable && (
							<Button variant="outline" size="sm" onClick={() => onEdit(true)} data-testid={`${testid}-edit`}>
								{present ? "Replace" : "Add key"}
							</Button>
						)}
						{present && (
							<Toggle
								checked={!disabled}
								onChange={(on) => void actions.enable(id, on)}
								label={`Use the ${name} key`}
								testid={`${testid}-enabled`}
							/>
						)}
					</div>
				)}
			</div>
			{info && !present && <p className="text-xs leading-relaxed text-pretty text-ink-2">{info.description}</p>}
			{editing && (
				<KeyEditor
					label={name}
					testid={testid}
					onCancel={() => onEdit(false)}
					onSave={async (value) => {
						if (await actions.save(id, value)) onEdit(false);
					}}
				/>
			)}
		</Row>
	);
}

export function PlainSettingRow({ name, icon, status, problem, actions }: Omit<KeyRowProps, "editing" | "onEdit">) {
	const { id, info, value = "", source } = status;
	const testid = `key-${id.toLowerCase()}`;
	return (
		<Row problem={problem} testid={testid}>
			<div className="flex items-center gap-3 max-sm:flex-wrap">
				<ProviderIcon provider={icon} className="size-5" />
				<div className="min-w-0 flex-1">
					<p className="font-ui text-sm font-medium text-pretty text-foreground">{name}</p>
					<p className="text-xs text-pretty text-ink-2">{info?.description}</p>
				</div>
				{source === "env" ? (
					<span className="font-mono text-xs text-ink-2">{value}</span>
				) : (
					<CommitInput
						value={value}
						placeholder="westeurope"
						ariaLabel={name}
						testid={`${testid}-input`}
						onCommit={(typed) => {
							const region = typed.toLowerCase().replace(/\s+/g, "");
							void (region ? actions.save(id, region) : actions.remove(id));
						}}
					/>
				)}
			</div>
		</Row>
	);
}
