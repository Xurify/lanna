"use client";

import { useEffect, useState, type ReactNode } from "react";
import { LoaderCircleIcon, Volume2Icon } from "lucide-react";
import { SPEEDS, setSpeed, speak, unlockSpeechAudio, useActiveLanguage, useSpeed } from "@/components/speech";
import { setSoundOn, setVolume, sfx, soundOn } from "@/components/lesson/sound";
import { useSound } from "@/components/sound-control";
import { useModelCatalog } from "@/components/model-catalog-hook";
import {
	setVoiceEdgeSpeaker,
	setVoiceElevenLabsSpeaker,
	setVoiceMicLanguage,
	setVoiceShareScreen,
	setVoiceSlowTarget,
	setVoiceSttEngine,
	setVoiceTtsEngine,
	useVoiceEdgeSpeaker,
	useVoiceElevenLabsSpeaker,
	useVoiceMicLanguage,
	useVoiceShareScreen,
	useVoiceSlowTarget,
	useVoiceSttEngine,
	useVoiceTtsEngine,
} from "@/components/chat/voice-setting";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { Slider } from "@/components/ui/slider";
import { CapLabel } from "@/components/ui/cap-label";
import { cn } from "@/lib/utils";
import { useSettingsSaved } from "@/components/settings-signal";
import {
	TUTOR_VOICE,
	type AuthKeyStatus,
	type VoiceMicLanguage,
	type VoiceSttEngineChoice,
	type VoiceTtsEngineChoice,
} from "@/src/core";
import { SettingsRow, SettingsSegmented, Toggle } from "./controls.tsx";
import { ProviderIcon } from "./provider-icons.tsx";

import { useWordTranslationMode, type WordTranslationMode } from "./word-translation-mode.ts";

function useDeeplActive(): boolean {
	const [active, setActive] = useState(false);
	const load = () =>
		fetch("/api/keys")
			.then((r) => r.json())
			.then((body: { keys?: AuthKeyStatus[] }) =>
				setActive(Boolean(body.keys?.some((k) => k.id === "DEEPL_API_KEY" && k.present && !k.disabled))),
			)
			.catch(() => setActive(false));
	useEffect(() => {
		void load();
	}, []);
	useSettingsSaved((section) => {
		if (section === "keys") void load();
	});
	return active;
}

export function WordLookupModeRow() {
	const [mode, setMode] = useWordTranslationMode();
	const deepl = useDeeplActive();
	const options: readonly { value: WordTranslationMode; label: string; icon?: ReactNode }[] = [
		{ value: "dictionary", label: "Dictionary" },
		{ value: "hybrid", label: "Hybrid" },
		{
			value: "google",
			label: "Translator",
			icon: <ProviderIcon provider={deepl ? "deepl" : "googletranslate"} className="size-3.5" />,
		},
	];
	return (
		<SettingsRow
			label="Word lookup translation"
			hint="Dictionary: the app's own word list, works offline. Hybrid: a translator's translation, plus the base form and grammar from the dictionary. Translator: its translation only. The translator is DeepL when its key is set in API keys, otherwise Google Translate."
			testid="row-word-lookup-mode"
		>
			<SettingsSegmented
				options={options}
				value={mode}
				onChange={setMode}
				ariaLabel="Word lookup translation mode"
				testid="word-lookup-mode"
			/>
		</SettingsRow>
	);
}

export function PlaybackSpeedRow() {
	const speed = useSpeed();
	return (
		<SettingsRow
			label="Playback speed"
			hint="How fast spoken lessons, listening and the tutor's examples play. Saved on this device."
			testid="row-playback-speed"
		>
			<SettingsSegmented
				options={SPEEDS.map((s): { value: number; label: string } => ({ value: s, label: `${s}×` }))}
				value={speed}
				onChange={setSpeed}
				ariaLabel="Playback speed"
				testid="playback-speed"
			/>
		</SettingsRow>
	);
}

export function VolumeRow() {
	const { level } = useSound();
	return (
		<SettingsRow
			label="Volume"
			hint="Spoken audio and lesson sounds, on top of your system volume. Saved on this device."
			testid="row-volume"
		>
			<div className="flex w-56 shrink-0 items-center gap-3">
				<Slider
					value={level}
					onChange={setVolume}
					onCommit={() => sfx.tap()}
					label="Volume"
					className="flex-1"
					testid="volume"
				/>
				<span className="w-9 text-right font-ui text-xs font-semibold tabular-nums text-muted-foreground">
					{Math.round(level * 100)}%
				</span>
			</div>
		</SettingsRow>
	);
}

export function LessonSoundsRow() {
	const [on, setOn] = useState(() => soundOn());
	return (
		<SettingsRow
			label="Lesson sounds"
			hint="A chime for a right answer, a soft low note for a miss. Saved on this device."
			testid="row-lesson-sounds"
		>
			<Toggle
				checked={on}
				label="Lesson sounds"
				testid="toggle-lesson-sounds"
				onChange={(next) => {
					setSoundOn(next);
					setOn(next);
				}}
			/>
		</SettingsRow>
	);
}

export function SpeechEngineSettingsRows() {
	const { catalog } = useModelCatalog();
	const sttEngine = useVoiceSttEngine();
	const ttsEngine = useVoiceTtsEngine();

	const availableStt = catalog?.sttEngines ?? (catalog?.dictationReady ? ["deepgram"] : []);
	const sttStatus =
		availableStt.length > 0
			? `Configured: ${availableStt.map((id) => (id === "elevenlabs" ? "ElevenLabs" : id === "deepgram" ? "Deepgram" : "Groq")).join(", ")}.`
			: "No speech-to-text key added yet. Add ElevenLabs, Deepgram, or Groq in API keys.";

	const sttOptions: readonly { value: VoiceSttEngineChoice; label: string; icon?: ReactNode }[] = [
		{ value: "auto", label: "Auto" },
		{ value: "elevenlabs", label: "ElevenLabs", icon: <ProviderIcon provider="elevenlabs" className="size-3.5" /> },
		{ value: "deepgram", label: "Deepgram", icon: <ProviderIcon provider="deepgram" className="size-3.5" /> },
		{ value: "groq", label: "Groq", icon: <ProviderIcon provider="groq" className="size-3.5" /> },
	];

	const ttsOptions: readonly { value: VoiceTtsEngineChoice; label: string; icon?: ReactNode }[] = [
		{ value: "auto", label: "Auto" },
		{ value: "elevenlabs", label: "ElevenLabs", icon: <ProviderIcon provider="elevenlabs" className="size-3.5" /> },
		{ value: "edge", label: "Edge (free)" },
	];

	return (
		<>
			<SettingsRow
				label="Speech recognition"
				hint={`Which service listens when you dictate, use Speak, or use Lanna Voice. Deepgram Nova-3 streams words live; ElevenLabs Scribe and Groq Whisper auto-detect languages. ${sttStatus}`}
				testid="row-voice-stt-engine"
			>
				<ProviderChoiceGroup
					options={sttOptions}
					value={sttEngine}
					onChange={setVoiceSttEngine}
					ariaLabel="Speech recognition provider"
					testid="voice-stt-engine"
				/>
			</SettingsRow>
			<SettingsRow
				label="Spoken voice"
				hint={
					catalog?.elevenLabsReady
						? "Auto uses ElevenLabs when keyed, or Edge Neural voices for free across lessons, reading, and Lanna Voice. Pick Edge to save ElevenLabs characters."
						: "Uses free Edge Neural voices across the app until you add an ElevenLabs key in API keys."
				}
				testid="row-voice-tts-engine"
			>
				<ProviderChoiceGroup
					options={ttsOptions}
					value={ttsEngine}
					onChange={setVoiceTtsEngine}
					ariaLabel="Spoken voice provider"
					testid="voice-tts-engine"
				/>
			</SettingsRow>
		</>
	);
}

interface TtsVoiceChoice {
	id: string;
	name: string;
	detail?: string;
}

interface TtsVoiceListResponse {
	elevenLabsReady: boolean;
	edge: TtsVoiceChoice[];
	elevenlabs: TtsVoiceChoice[];
}

function useTtsVoiceList(): TtsVoiceListResponse | null {
	const [voices, setVoices] = useState<TtsVoiceListResponse | null>(null);
	const load = () =>
		fetch("/api/tts/voices", { cache: "no-store" })
			.then((response) => (response.ok ? (response.json() as Promise<TtsVoiceListResponse>) : null))
			.then((data) => {
				if (data) setVoices(data);
			})
			.catch(() => {});
	useEffect(() => {
		void load();
	}, []);
	useSettingsSaved((section) => {
		if (section === "keys") void load();
	});
	return voices;
}

export function LannaVoiceSettingsRows() {
	const { catalog } = useModelCatalog();
	const activeLanguage = useActiveLanguage();
	const ttsEngine = useVoiceTtsEngine();
	const edgeSpeaker = useVoiceEdgeSpeaker();
	const elevenLabsSpeaker = useVoiceElevenLabsSpeaker();
	const micLanguage = useVoiceMicLanguage();
	const slowTarget = useVoiceSlowTarget();
	const shareScreen = useVoiceShareScreen();
	const voiceList = useTtsVoiceList();
	const [previewing, setPreviewing] = useState(false);

	const elevenLabsReady = voiceList?.elevenLabsReady ?? catalog?.elevenLabsReady ?? false;
	const useElevenLabs = ttsEngine === "elevenlabs" || (ttsEngine === "auto" && elevenLabsReady);
	const activeChoices = useElevenLabs ? (voiceList?.elevenlabs ?? []) : (voiceList?.edge ?? []);
	const selectedSpeaker = useElevenLabs ? elevenLabsSpeaker : edgeSpeaker;
	const setSpeaker = useElevenLabs ? setVoiceElevenLabsSpeaker : setVoiceEdgeSpeaker;
	const defaultLabel = useElevenLabs ? "Default (Alice)" : "Default (Ava · US)";

	const speakerOptions: { value: string; label: string }[] = [
		{ value: "", label: defaultLabel },
		...activeChoices.map((voice) => ({
			value: voice.id,
			label: voice.detail ? `${voice.name} · ${voice.detail}` : voice.name,
		})),
	];
	if (selectedSpeaker && !speakerOptions.some((option) => option.value === selectedSpeaker)) {
		speakerOptions.push({ value: selectedSpeaker, label: selectedSpeaker });
	}

	const previewSpeaker = async () => {
		if (previewing) return;
		setPreviewing(true);
		setSoundOn(true);
		unlockSpeechAudio();
		try {
			await speak(
				"Hi, I'm Lanna. Ask me anything while you study.",
				TUTOR_VOICE,
				selectedSpeaker ? { voice: selectedSpeaker } : {},
			);
		} finally {
			setPreviewing(false);
		}
	};

	const langOptions: readonly { value: VoiceMicLanguage; label: string }[] = [
		{ value: "auto", label: "Auto" },
		{ value: "en", label: "English" },
		{ value: "target", label: activeLanguage?.english ?? "Target" },
	];

	return (
		<>
			<SettingsRow
				label="Voice"
				hint={
					useElevenLabs
						? "Choose which ElevenLabs voice speaks for Lanna Voice. Lists voices from your ElevenLabs account when keyed."
						: "Choose which free Edge Neural English voice speaks for Lanna Voice."
				}
				testid="row-voice-speaker"
			>
				<div className="flex w-full items-center gap-2 sm:w-auto">
					<ChoiceMenu
						value={selectedSpeaker}
						options={speakerOptions}
						onChange={setSpeaker}
						ariaLabel="Lanna Voice speaker"
						compact
						className="min-w-0 flex-1 sm:w-56 sm:flex-none"
					/>
					<button
						type="button"
						data-testid="voice-speaker-preview"
						disabled={previewing}
						onClick={() => void previewSpeaker()}
						className="q-hit lanna-press inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-xl border border-border/80 bg-background px-3 font-ui text-xs font-medium text-foreground transition-colors hover:border-border disabled:opacity-60"
					>
						{previewing ? (
							<LoaderCircleIcon className="size-3.5 animate-spin" aria-hidden="true" />
						) : (
							<Volume2Icon className="size-3.5" aria-hidden="true" />
						)}
						<CapLabel>Preview</CapLabel>
					</button>
				</div>
			</SettingsRow>
			<SettingsRow
				label="Microphone language"
				hint={`Auto detects English or ${activeLanguage?.english ?? "your target language"} on ElevenLabs and Groq. Switch to English when asking grammar questions on Deepgram.`}
				testid="row-voice-mic-language"
			>
				<SettingsSegmented
					options={langOptions}
					value={micLanguage}
					onChange={setVoiceMicLanguage}
					ariaLabel="Microphone language"
					testid="voice-mic-language"
				/>
			</SettingsRow>
			<SettingsRow
				label={`Slow ${activeLanguage?.english ?? "target"} phrases`}
				hint="Play target-language phrases marked in Lanna Voice replies more slowly while keeping English explanations at normal speed."
				testid="row-voice-slow-target"
			>
				<Toggle
					checked={slowTarget}
					label="Slow target phrases"
					testid="toggle-voice-slow-target"
					onChange={setVoiceSlowTarget}
				/>
			</SettingsRow>
			<SettingsRow
				label="Share current page"
				hint="When you speak from the Lanna Voice bar on Grammar, Words, or Mistakes, share the page and heading you are looking at."
				testid="row-voice-share-screen"
			>
				<Toggle
					checked={shareScreen}
					label="Share current page"
					testid="toggle-voice-share-screen"
					onChange={setVoiceShareScreen}
				/>
			</SettingsRow>
		</>
	);
}

function ProviderChoiceGroup<T extends string>({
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
		<div role="radiogroup" aria-label={ariaLabel} data-testid={testid} className="flex flex-wrap gap-1.5">
			{options.map((option) => {
				const active = option.value === value;
				return (
					<button
						key={option.value}
						type="button"
						role="radio"
						aria-checked={active}
						data-testid={`${testid}-${option.value}`}
						onClick={() => onChange(option.value)}
						className={cn(
							"q-hit inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 font-ui text-xs font-medium whitespace-nowrap transition-colors",
							active
								? "border-teal/50 bg-card text-teal-2 shadow-raise"
								: "border-border/60 bg-card/70 text-ink-2 hover:border-border hover:bg-card hover:text-foreground",
						)}
					>
						{option.icon}
						<CapLabel>{option.label}</CapLabel>
					</button>
				);
			})}
		</div>
	);
}
