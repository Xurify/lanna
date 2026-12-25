"use client";

import { useEffect, useId, useState } from "react";
import { useBackdropDismiss } from "@/components/backdrop-dismiss";
import { useModelCatalog } from "@/components/model-catalog-hook";
import { KeyEditor } from "@/components/settings/key-editor";
import { ModelChoiceRow } from "@/components/settings/model-choice";
import { ProviderIcon } from "@/components/settings/provider-icons";
import { SubscriptionsSection } from "@/components/settings/subscriptions-section";
import { saveKey } from "@/components/settings/use-keys";
import { notifySettingsSaved } from "@/components/settings-signal";
import { Button } from "@/components/ui/button";
import { DialogPortal } from "@/components/ui/dialog";
import {
	formDialogBackdrop,
	formDialogBody,
	FormDialogFooter,
	FormDialogHeader,
	formDialogPanel,
} from "@/components/ui/form-dialog";
import { Picker } from "@/components/ui/picker";
import { cn } from "@/lib/utils";
import {
	belongsToLayoutAccent,
	PROVIDER_KEYS,
	readyToChat,
	type ModelCatalogResponse,
	type ModelsSettings,
	type ProviderKey,
} from "@/src/core";

const NEEDED = ["strong", "cheap"] as const;

export function stillOffered({ models, slots }: ModelCatalogResponse): ModelsSettings {
	return Object.fromEntries(
		Object.entries(slots).filter(([, choice]) =>
			models.some(({ provider, id }) => provider === choice.model.provider && id === choice.model.id),
		),
	);
}

function ConnectStep() {
	const [provider, setProvider] = useState<ProviderKey | null>(null);
	const [problem, setProblem] = useState<string | null>(null);
	return (
		<div className="flex flex-col gap-6" data-testid="setup-connect">
			<div className="flex flex-col gap-2">
				<h3 className="font-ui text-sm font-semibold text-balance text-foreground">With an API key</h3>
				<Picker
					label="Provider"
					testid="setup-provider"
					items={PROVIDER_KEYS}
					idOf={({ id }) => id}
					chosenId={provider?.id}
					search={{ placeholder: "Search providers", textsOf: ({ label, id }) => [label, id] }}
					trigger={provider?.label ?? "Choose a provider"}
					onPick={(picked) => {
						setProvider(picked);
						setProblem(null);
					}}
				>
					{({ id, label }) => (
						<span className="flex items-center gap-2.5">
							<ProviderIcon provider={id} className="size-4" />
							{label}
						</span>
					)}
				</Picker>
				{provider && (
					<KeyEditor
						key={provider.id}
						label={provider.label}
						testid="setup-key"
						onSave={async (value) => setProblem(await saveKey(provider.envVar, value))}
					/>
				)}
				{problem && (
					<p role="alert" className="text-sm text-pretty text-miss" data-testid="setup-key-error">
						{problem}
					</p>
				)}
			</div>
			<div className="flex flex-col gap-2">
				<h3 className="font-ui text-sm font-semibold text-balance text-foreground">With a subscription you have</h3>
				<SubscriptionsSection />
			</div>
		</div>
	);
}

export function SetupDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
	return open ? <OpenSetupDialog onClose={onClose} onDone={onDone} /> : null;
}

function OpenSetupDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
	const { catalog } = useModelCatalog();
	const [changed, setChanged] = useState<ModelsSettings>({});
	const [connecting, setConnecting] = useState(false);
	const [saving, setSaving] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	const titleId = useId();
	const backdrop = useBackdropDismiss(onClose);
	const models = { ...(catalog && stillOffered(catalog)), ...changed };
	const connected = Boolean(catalog?.models.length);
	const choosing = connected && !connecting;
	const modelCount = catalog?.models.length;

	useEffect(() => setConnecting(false), [modelCount]);

	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || belongsToLayoutAccent(event)) return;
			event.preventDefault();
			event.stopPropagation();
			onClose();
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [onClose]);

	const save = async () => {
		setSaving(true);
		const response = await fetch("/api/settings/models", {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(models),
		}).catch(() => null);
		setSaving(false);
		if (!response?.ok) {
			const { error } = (await response?.json().catch(() => null)) ?? {};
			setProblem(error ?? "Your models could not be saved. Check that Lanna is running, then try again.");
			return;
		}
		notifySettingsSaved("models");
		onDone();
	};

	return (
		<DialogPortal>
			<div className={formDialogBackdrop} {...backdrop}>
				<div
					role="dialog"
					aria-modal="true"
					aria-labelledby={titleId}
					data-testid="setup-dialog"
					className={cn(formDialogPanel, "max-w-xl")}
				>
					<FormDialogHeader id={titleId} onClose={onClose}>
						{choosing ? "Choose your tutor’s models" : "Connect your tutor"}
					</FormDialogHeader>
					<div className={formDialogBody}>
						<p className="mb-5 text-sm leading-relaxed text-pretty text-ink-2">
							{choosing
								? "Strong runs your tutor, so pick a good one. Cheap does the everyday work; a small, fast model is plenty."
								: "Lanna teaches with an AI model you choose. The key stays on this computer."}
						</p>
						{choosing ? (
							<div className="flex flex-col gap-2" data-testid="setup-models">
								{NEEDED.map((slot) => (
									<ModelChoiceRow
										key={slot}
										slot={slot}
										choice={models[slot]}
										catalog={catalog?.models}
										onChange={(choice) => setChanged({ ...changed, [slot]: choice })}
									/>
								))}
							</div>
						) : (
							<ConnectStep />
						)}
					</div>
					{connected && (
						<FormDialogFooter
							status={
								problem && (
									<p role="alert" className="text-pretty text-miss">
										{problem}
									</p>
								)
							}
						>
							<Button variant="outline" onClick={() => setConnecting(!connecting)}>
								{choosing ? "Add another key" : "Back to models"}
							</Button>
							{choosing && (
								<Button disabled={!readyToChat(models) || saving} onClick={save} data-testid="setup-save">
									{saving ? "Saving…" : "Save models"}
								</Button>
							)}
						</FormDialogFooter>
					)}
				</div>
			</div>
		</DialogPortal>
	);
}
