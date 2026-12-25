"use client";

import { useModelCatalog } from "@/components/model-catalog-hook";
import { Button } from "@/components/ui/button";
import {
	MODEL_SLOTS,
	type ModelsSettings,
	type SearchEngineId,
	type ToolSettings,
	type TranscriptionSettings,
} from "@/src/core";
import { SettingsGroup, SettingsRow, SettingsSegmented, Toggle } from "./controls.tsx";
import { ModelChoiceRow } from "./model-choice.tsx";

const TRANSCRIBERS = [
	{ value: "automatic", label: "Automatic" },
	{ value: "whisper", label: "Whisper" },
	{ value: "elevenlabs", label: "ElevenLabs" },
] as const;

const SEARCH_ENGINE_LABELS: Record<SearchEngineId, string> = {
	context: "Context",
	tavily: "Tavily",
	brave: "Brave",
};

const SEARCH_ENGINES = [
	{ value: "automatic", label: "Automatic" },
	{ value: "context", label: "Context" },
	{ value: "tavily", label: "Tavily" },
	{ value: "brave", label: "Brave" },
] as const;

function withSearchEngine(tools: ToolSettings | undefined, engine: SearchEngineId | "automatic"): ToolSettings {
	const next: ToolSettings = {
		...(tools?.research !== undefined ? { research: tools.research } : {}),
		...(tools?.pdf !== undefined ? { pdf: tools.pdf } : {}),
	};
	if (engine !== "automatic") next.searchEngine = engine;
	return next;
}

export function AiSection({
	models,
	tools,
	transcription,
	onModelsChange,
	onToolsChange,
	onTranscriptionChange,
	onOpenKeys,
}: {
	models: ModelsSettings | undefined;
	tools: ToolSettings | undefined;
	transcription: TranscriptionSettings | undefined;
	onModelsChange: (next: ModelsSettings) => void;
	onToolsChange: (next: ToolSettings) => void;
	onTranscriptionChange: (next: TranscriptionSettings) => void;
	onOpenKeys: () => void;
}) {
	const { catalog } = useModelCatalog();
	const configuredSearch = catalog?.searchEngines ?? [];
	const searchHint =
		configuredSearch.length > 0
			? `Configured: ${configuredSearch.map((id) => SEARCH_ENGINE_LABELS[id]).join(", ")}. Automatic tries Context, Tavily, then Brave.`
			: "No search key added yet. Add Context, Tavily, or Brave in API keys.";

	return (
		<>
			<SettingsGroup label="Models" testid="group-models">
				{catalog?.models.length === 0 && (
					<div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-teal-wash px-4 py-3">
						<p className="text-sm text-pretty text-foreground">Add a key or sign in first, then choose your models.</p>
						<Button size="sm" onClick={onOpenKeys} data-testid="open-keys">
							Add an AI key
						</Button>
					</div>
				)}
				{MODEL_SLOTS.map((slot) => (
					<ModelChoiceRow
						key={slot}
						slot={slot}
						choice={models?.[slot]}
						catalog={catalog?.models}
						onChange={(choice) => onModelsChange({ ...models, [slot]: choice })}
					/>
				))}
			</SettingsGroup>
			<SettingsGroup label="Tools" testid="group-tools">
				<SettingsRow
					label="Web research"
					hint="Lets the tutor look up facts online when you ask. Needs a search key in API keys."
					stack={false}
					testid="tool-row-research"
				>
					<Toggle
						checked={tools?.research !== false}
						label="Web research"
						testid="toggle-tool-research"
						onChange={(research) => onToolsChange({ ...tools, research })}
					/>
				</SettingsRow>
				<SettingsRow
					label="Read PDFs"
					hint="Uses the PDF reader for long or scanned PDFs you attach."
					stack={false}
					testid="tool-row-pdf"
				>
					<Toggle
						checked={tools?.pdf !== false}
						label="Read PDFs"
						testid="toggle-tool-pdf"
						onChange={(pdf) => onToolsChange({ ...tools, pdf })}
					/>
				</SettingsRow>
				<SettingsRow
					label="Search engine"
					hint={searchHint}
					dimmed={configuredSearch.length === 0}
					testid="row-search-engine"
				>
					<SettingsSegmented
						options={SEARCH_ENGINES}
						value={tools?.searchEngine ?? "automatic"}
						ariaLabel="Search engine"
						testid="search-engine"
						onChange={(engine) => onToolsChange(withSearchEngine(tools, engine))}
					/>
				</SettingsRow>
			</SettingsGroup>
			<SettingsGroup label="Videos" testid="group-videos">
				<SettingsRow
					label="Who writes down the speech"
					hint={
						catalog?.elevenLabsReady === false
							? "For a video without captions. Whisper runs on this computer; ElevenLabs needs its key in API keys."
							: "For a video without captions. Whisper runs on this computer; ElevenLabs costs a little per minute."
					}
					testid="row-transcription"
				>
					<SettingsSegmented
						options={TRANSCRIBERS}
						value={transcription?.engine ?? "automatic"}
						ariaLabel="Who writes down the speech"
						testid="transcription"
						onChange={(engine) => onTranscriptionChange(engine === "automatic" ? {} : { engine })}
					/>
				</SettingsRow>
			</SettingsGroup>
		</>
	);
}
