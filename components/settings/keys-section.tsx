"use client";

import { useState } from "react";
import { Picker } from "@/components/ui/picker";
import { PROVIDER_KEYS, SERVICE_KEYS, type KeyStatus, type ProviderKey } from "@/src/core";
import { SettingsGroup } from "./controls.tsx";
import { KeyRow, PlainSettingRow } from "./key-row.tsx";
import { ProviderIcon } from "./provider-icons.tsx";
import { SubscriptionsSection } from "./subscriptions-section.tsx";
import { useKeys } from "./use-keys.ts";

const SERVICE_GROUPS = [
	{
		label: "Voices and speaking",
		ids: ["ELEVENLABS_API_KEY", "AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION", "PHONIC_API_KEY"],
	},
	{ label: "Dictation", ids: ["DEEPGRAM_API_KEY"] },
	{ label: "Translation", ids: ["DEEPL_API_KEY"] },
	{ label: "Web search", ids: ["CONTEXT_API_KEY", "TAVILY_API_KEY", "BRAVE_API_KEY"] },
	{ label: "Backup", ids: ["CLOUDFLARE_API_TOKEN"] },
];

function missing(id: string): KeyStatus {
	return {
		id,
		info: null,
		present: false,
		masked: null,
		source: "none",
		shadowedByEnv: false,
		disabled: false,
		savedAt: null,
	};
}

export function KeysSection({ initialRow }: { initialRow?: string }) {
	const { keys, problems, ...actions } = useKeys();
	const [editing, setEditing] = useState(initialRow);
	if (!keys)
		return (
			<p role="status" className="text-sm text-pretty text-ink-2">
				Loading your keys…
			</p>
		);

	const statusOf = (id: string) => keys.find((key) => key.id === id) ?? missing(id);
	const providerOf = (id: string) => PROVIDER_KEYS.find(({ envVar }) => envVar === id);
	const isService = (id: string) => SERVICE_KEYS.some((service) => service.id === id);
	const row = (id: string) => {
		const provider = providerOf(id);
		const status = statusOf(id);
		const name = provider?.label ?? status.info?.label ?? id;
		const shared = { name, icon: provider?.id ?? name, status, problem: problems[id], actions };
		return status.info?.notSecret ? (
			<PlainSettingRow key={id} {...shared} />
		) : (
			<KeyRow key={id} {...shared} editing={editing === id} onEdit={(open) => setEditing(open ? id : undefined)} />
		);
	};

	const listed = keys.map(({ id }) => id).filter((id) => !isService(id));
	const adding = editing !== undefined && !listed.includes(editing) && providerOf(editing) ? [editing] : [];
	const addable = PROVIDER_KEYS.filter(({ envVar }) => !listed.includes(envVar));

	return (
		<>
			<SettingsGroup
				label="AI models"
				hint="One key is enough. Choose the models it runs under AI models."
				testid="group-provider-keys"
			>
				{[...listed, ...adding].map(row)}
				<Picker<ProviderKey>
					label="Add a provider key"
					testid="add-provider"
					items={addable}
					idOf={({ id }) => id}
					search={{ placeholder: "Search providers", textsOf: ({ label, id }) => [label, id] }}
					trigger="Add a provider key"
					onPick={({ envVar }) => setEditing(envVar)}
				>
					{({ id, label }) => (
						<span className="flex items-center gap-2.5">
							<ProviderIcon provider={id} className="size-4" />
							{label}
						</span>
					)}
				</Picker>
			</SettingsGroup>
			<SettingsGroup label="Subscriptions" testid="group-subscriptions">
				<SubscriptionsSection />
			</SettingsGroup>
			{SERVICE_GROUPS.map(({ label, ids }) => (
				<SettingsGroup key={label} label={label}>
					{ids.map(row)}
				</SettingsGroup>
			))}
		</>
	);
}
