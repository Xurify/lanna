"use client";

import { useState } from "react";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function KeyEditor({
	label,
	onSave,
	onCancel,
	testid,
}: {
	label: string;
	onSave: (value: string) => Promise<unknown>;
	onCancel?: () => void;
	testid: string;
}) {
	const [value, setValue] = useState("");
	const [shown, setShown] = useState(false);
	const [saving, setSaving] = useState(false);
	return (
		<form
			className="flex gap-2 max-sm:flex-wrap"
			onSubmit={async (event) => {
				event.preventDefault();
				setSaving(true);
				await onSave(value);
				setSaving(false);
			}}
			onKeyDown={(event) => {
				if (event.key !== "Escape" || !onCancel) return;
				event.stopPropagation();
				onCancel();
			}}
		>
			<span className="relative min-w-0 flex-1 max-sm:basis-full">
				<Input
					type={shown ? "text" : "password"}
					value={value}
					onChange={(event) => setValue(event.target.value)}
					placeholder="Paste the key"
					aria-label={`${label} key`}
					autoComplete="off"
					spellCheck={false}
					autoFocus
					className="pe-10 font-mono"
					data-testid={`${testid}-input`}
				/>
				<button
					type="button"
					aria-pressed={shown}
					aria-label={shown ? "Hide the key" : "Show the key"}
					onClick={() => setShown(!shown)}
					className="absolute inset-e-0 top-0 grid h-9 w-10 place-items-center rounded-md text-ink-3 hover:text-foreground"
				>
					{shown ? <EyeOffIcon className="size-4" /> : <EyeIcon className="size-4" />}
				</button>
			</span>
			<Button type="submit" disabled={saving || !value.trim()} data-testid={`${testid}-save`}>
				{saving ? "Saving…" : "Save key"}
			</Button>
			{onCancel && (
				<Button type="button" variant="ghost" onClick={onCancel}>
					Cancel
				</Button>
			)}
		</form>
	);
}
