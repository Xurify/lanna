"use client";

import { useModelCatalog } from "@/components/model-catalog-hook";
import { Button } from "@/components/ui/button";
import { MODEL_SLOTS, type ModelsSettings, type TranscriptionSettings } from "@/src/core";
import { SettingsGroup, SettingsRow, SettingsSegmented } from "./controls.tsx";
import { ModelChoiceRow } from "./model-choice.tsx";

const TRANSCRIBERS = [
	{ value: "automatic", label: "Automatic" },
	{ value: "whisper", label: "Whisper" },
	{ value: "elevenlabs", label: "ElevenLabs" },
] as const;

export function AiSection({
	models,
	transcription,
	onModelsChange,
	onTranscriptionChange,
	onOpenKeys,
}: {
	models: ModelsSettings | undefined;
	transcription: TranscriptionSettings | undefined;
	onModelsChange: (next: ModelsSettings) => void;
	onTranscriptionChange: (next: TranscriptionSettings) => void;
	onOpenKeys: () => void;
}) {
	const { catalog } = useModelCatalog();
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
