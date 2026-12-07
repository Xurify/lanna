"use client";

import { useState } from "react";
import { formatUsd } from "@/components/usage-format";
import { CapLabel } from "@/components/ui/cap-label";
import type { VoiceFeature, VoiceHistoryEntry, VoiceService, VoiceSpend } from "@/src/core";
import { SettingsGroup } from "./controls.tsx";
import { ProviderIcon } from "./provider-icons.tsx";

const SERVICE_LABEL: Record<VoiceService, string> = {
	phonic: "Phonic",
	"openai-realtime": "OpenAI Realtime",
	"elevenlabs-tts": "ElevenLabs voices",
	"elevenlabs-stt": "ElevenLabs Scribe",
	deepgram: "Deepgram",
	"groq-stt": "Groq Whisper",
};

const SERVICE_ICON: Record<VoiceService, string> = {
	phonic: "phonic",
	"openai-realtime": "openai",
	"elevenlabs-tts": "elevenlabs",
	"elevenlabs-stt": "elevenlabs",
	deepgram: "deepgram",
	"groq-stt": "groq",
};

const FEATURE_LABEL: Record<VoiceFeature, string> = {
	live: "Live talk call",
	speech: "Spoken answer",
	pronounce: "Pronunciation check",
	watch: "Video transcribed",
	voice: "Sentence spoken aloud",
	dictation: "Dictation",
};

const PER_CHARACTERS: ReadonlySet<VoiceService> = new Set(["elevenlabs-tts"]);

export function durationLabel(seconds: number): string {
	const total = Math.round(seconds);
	if (total < 60) return `${total} s`;
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	if (hours > 0) return minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`;
	const rest = total % 60;
	return rest > 0 ? `${minutes} min ${rest} s` : `${minutes} min`;
}

function charactersLabel(n: number): string {
	return `${n.toLocaleString("en-US")} ${n === 1 ? "character" : "characters"}`;
}

function amountLabel(entry: Pick<VoiceHistoryEntry, "service" | "seconds" | "characters">): string {
	return PER_CHARACTERS.has(entry.service) ? charactersLabel(entry.characters ?? 0) : durationLabel(entry.seconds ?? 0);
}

function whenLabel(iso: string): string {
	return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function dayLabel(iso: string): string {
	return new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

function ServiceName({ service }: { service: VoiceService }) {
	return (
		<span className="flex items-center gap-2">
			<ProviderIcon provider={SERVICE_ICON[service]} className="size-3.5 shrink-0" />
			<CapLabel>{SERVICE_LABEL[service]}</CapLabel>
		</span>
	);
}

const SHOWN = 12;

export function VoiceSpendGroups({ voice }: { voice: VoiceSpend }) {
	const [showAll, setShowAll] = useState(false);
	const history = showAll ? voice.history : voice.history.slice(0, SHOWN);
	const services = voice.byService.map((line) => line.service);

	return (
		<>
			<SettingsGroup
				label="Voice"
				testid="usage-voice"
				hint={
					<>
						Live talk, speech-to-text, spoken sentences and dictation, priced at each service&apos;s pay-as-you-go rate
						on {dayLabel(`${voice.ratesAsOf}T12:00:00Z`)}. A plan with included minutes or credits pays less.
					</>
				}
			>
				<table className="w-full text-sm">
					<tbody>
						{voice.byService.map((line) => (
							<tr key={line.service} className="border-t border-border/40 first:border-t-0">
								<td className="py-1.5 pr-3 text-foreground">
									<ServiceName service={line.service} />
								</td>
								<td className="py-1.5 pr-3 text-muted-foreground">
									{line.uses} {line.uses === 1 ? "use" : "uses"} ·{" "}
									{PER_CHARACTERS.has(line.service) ? charactersLabel(line.characters) : durationLabel(line.seconds)}
								</td>
								<td className="py-1.5 text-right tabular-nums text-foreground">{formatUsd(line.usd)}</td>
							</tr>
						))}
						{voice.byService.length === 0 && (
							<tr>
								<td className="py-1.5 text-muted-foreground">No paid voice calls yet.</td>
							</tr>
						)}
					</tbody>
				</table>
				<p className="text-xs leading-relaxed text-muted-foreground">
					{voice.library.clips > 0 && (
						<>
							Includes {voice.library.clips.toLocaleString("en-US")} ElevenLabs{" "}
							{voice.library.clips === 1 ? "clip" : "clips"} made before tracking began (
							{charactersLabel(voice.library.characters)}, {formatUsd(voice.library.usd)}), counted from the audio
							library.{" "}
						</>
					)}
					{voice.since && <>Tracked since {dayLabel(voice.since)}. </>}
					{services.length > 0 && (
						<>
							Rates:{" "}
							{services.map((service, i) => (
								<span key={service}>
									{i > 0 && ", "}
									<a
										href={voice.sources[service]}
										target="_blank"
										rel="noreferrer"
										className="underline underline-offset-4 hover:text-foreground"
									>
										{SERVICE_LABEL[service]}
									</a>
								</span>
							))}
							.
						</>
					)}
				</p>
			</SettingsGroup>

			{voice.history.length > 0 && (
				<SettingsGroup label="Voice history">
					<table className="w-full text-sm" data-testid="usage-voice-history">
						<tbody>
							{history.map((entry, i) => (
								<tr key={`${entry.at}-${i}`} className="border-t border-border/40 align-top first:border-t-0">
									<td className="py-1.5 pr-3">
										<p className="text-foreground">{FEATURE_LABEL[entry.feature]}</p>
										{entry.topic && <p className="line-clamp-2 text-foreground">{entry.topic}</p>}
										<p className="text-xs text-muted-foreground">
											{whenLabel(entry.at)} · {SERVICE_LABEL[entry.service]} · {amountLabel(entry)}
										</p>
									</td>
									<td className="py-1.5 text-right tabular-nums text-foreground">{formatUsd(entry.usd)}</td>
								</tr>
							))}
						</tbody>
					</table>
					{voice.history.length > SHOWN && (
						<button
							type="button"
							onClick={() => setShowAll((v) => !v)}
							className="self-start text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
						>
							{showAll ? "Show fewer" : `Show all ${voice.history.length}`}
						</button>
					)}
					{showAll && voice.historyTotal > voice.history.length && (
						<p className="text-xs text-muted-foreground">
							The newest {voice.history.length} of {voice.historyTotal.toLocaleString("en-US")}; the totals above count
							them all.
						</p>
					)}
				</SettingsGroup>
			)}
		</>
	);
}
