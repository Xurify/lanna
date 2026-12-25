import type { ComponentType, ReactNode } from "react";
import {
	BellIcon,
	BookMarkedIcon,
	CloudUploadIcon,
	CoinsIcon,
	DatabaseIcon,
	FeatherIcon,
	GraduationCapIcon,
	KeyboardIcon,
	KeyRoundIcon,
	PaletteIcon,
	SmartphoneIcon,
	SlidersHorizontalIcon,
	Volume2Icon,
} from "lucide-react";
import type { UserSettings } from "@/src/core";
import { AiSection } from "./ai-section.tsx";
import { AppearanceSection } from "./appearance-section.tsx";
import { BackupSection } from "./backup-section.tsx";
import { SettingsGroup, SettingsSection } from "./controls.tsx";
import {
	LessonSoundsRow,
	PlaybackSpeedRow,
	SpeechEngineSettingsRows,
	VolumeRow,
	WordLookupModeRow,
} from "./device-prefs.tsx";
import { DevicesSection } from "./devices-section.tsx";
import { KeyboardSection } from "./keyboard-section.tsx";
import { KeysSection } from "./keys-section.tsx";
import { LearnerSection } from "./learner-section.tsx";
import { NotificationsSection } from "./notifications-section.tsx";
import { ResetSection } from "./reset-section.tsx";
import { SourcesSection } from "./sources-section.tsx";
import { StorageSection } from "./storage-section.tsx";
import { SystemVoicesRow } from "./system-voices.tsx";
import { UpdateSettings } from "./update-settings.tsx";
import { UsageSection } from "./usage-section.tsx";

export type SavedSection = "general" | "models" | "tools" | "transcription" | "appearance" | "notifications";

export type SectionId =
	| "learner"
	| "sound"
	| "notifications"
	| "appearance"
	| "keyboard"
	| "ai"
	| "keys"
	| "usage"
	| "general"
	| "devices"
	| "data"
	| "backup"
	| "sources";

export interface SectionContext {
	settings: UserSettings;
	save: <Name extends SavedSection>(name: Name, next: NonNullable<UserSettings[Name]>) => void;
	close: () => void;
	show: (section: SectionId) => void;
	row: string | null;
}

interface Section {
	id: SectionId;
	label: string;
	icon: ComponentType<{ className?: string }>;
	findBy: string;
	render: (context: SectionContext) => ReactNode;
}

export const SECTION_GROUPS: ReadonlyArray<{ label: string; sections: readonly Section[] }> = [
	{
		label: "Lessons",
		sections: [
			{
				id: "learner",
				label: "Learning",
				icon: GraduationCapIcon,
				findBy: "languages goals level explain parallels purpose minutes days",
				render: ({ close, row }) => (
					<SettingsSection
						title="Learning"
						hint="Your languages, your goals, and how the tutor explains and checks."
						testid="section-learner"
					>
						<LearnerSection onClose={close} focusGoals={row === "goals"} />
					</SettingsSection>
				),
			},
			{
				id: "sound",
				label: "Sound",
				icon: Volume2Icon,
				findBy: "volume speed voice voices playback lesson sounds audio elevenlabs deepgram groq dictation speech",
				render: () => (
					<SettingsSection title="Sound" hint="Saved on this device." testid="section-sound">
						<SettingsGroup label="Voices and speech">
							<VolumeRow />
							<PlaybackSpeedRow />
							<SpeechEngineSettingsRows />
							<SystemVoicesRow />
						</SettingsGroup>
						<SettingsGroup label="Lessons">
							<LessonSoundsRow />
						</SettingsGroup>
					</SettingsSection>
				),
			},
			{
				id: "notifications",
				label: "Notifications",
				icon: BellIcon,
				findBy: "reminders alerts notify alarm wake bedside",
				render: ({ settings, save, close }) => (
					<NotificationsSection
						settings={settings.notifications}
						onSave={(next) => save("notifications", next)}
						onCloseDialog={close}
					/>
				),
			},
		],
	},
	{
		label: "Look and controls",
		sections: [
			{
				id: "appearance",
				label: "Appearance",
				icon: PaletteIcon,
				findBy: "theme day night dark light mode text size reading",
				render: ({ settings, save }) => (
					<SettingsSection title="Appearance" testid="section-appearance">
						<AppearanceSection appearance={settings.appearance} onChange={(next) => save("appearance", next)} />
					</SettingsSection>
				),
			},
			{
				id: "keyboard",
				label: "Keyboard",
				icon: KeyboardIcon,
				findBy: "shortcuts keys rebind hotkeys accents",
				render: () => (
					<SettingsSection title="Keyboard" hint="Click Rebind, then press the new keys." testid="section-keyboard">
						<KeyboardSection />
					</SettingsSection>
				),
			},
		],
	},
	{
		label: "Your tutor",
		sections: [
			{
				id: "ai",
				label: "AI models",
				icon: FeatherIcon,
				findBy:
					"models strong cheap pictures pdf thinking whisper transcription video tools web research search engine context tavily brave",
				render: ({ settings, save, show }) => (
					<SettingsSection title="AI models" hint="Which models teach you, and at what price." testid="section-ai">
						<AiSection
							models={settings.models}
							tools={settings.tools}
							transcription={settings.transcription}
							onModelsChange={(next) => save("models", next)}
							onToolsChange={(next) => save("tools", next)}
							onTranscriptionChange={(next) => save("transcription", next)}
							onOpenKeys={() => show("keys")}
						/>
					</SettingsSection>
				),
			},
			{
				id: "keys",
				label: "API keys",
				icon: KeyRoundIcon,
				findBy: "api key subscription provider search voice dictation translation",
				render: ({ row }) => (
					<SettingsSection
						title="API keys"
						hint="The keys and subscriptions Lanna may use. They stay on the computer that runs it."
						testid="section-keys"
					>
						<KeysSection key={row} initialRow={row ?? undefined} />
					</SettingsSection>
				),
			},
			{
				id: "usage",
				label: "Spending",
				icon: CoinsIcon,
				findBy: "spending cost money usage tokens",
				render: () => (
					<SettingsSection
						title="Spending"
						hint="What the AI and the voices have cost so far, from what each call reported."
						testid="section-usage"
					>
						<UsageSection />
					</SettingsSection>
				),
			},
		],
	},
	{
		label: "App and data",
		sections: [
			{
				id: "general",
				label: "General",
				icon: SlidersHorizontalIcon,
				findBy: "updates version dictionary word lookup",
				render: ({ settings, save }) => (
					<SettingsSection title="General" testid="section-general">
						<SettingsGroup label="Updates">
							<UpdateSettings
								autoUpdate={settings.general?.autoUpdate ?? true}
								onAutoUpdateChange={(autoUpdate) => save("general", { autoUpdate })}
							/>
						</SettingsGroup>
						<SettingsGroup label="Looking up a word">
							<WordLookupModeRow />
						</SettingsGroup>
					</SettingsSection>
				),
			},
			{
				id: "devices",
				label: "Devices",
				icon: SmartphoneIcon,
				findBy: "phone ipad tailscale remote access pair",
				render: () => (
					<SettingsSection
						title="Devices"
						hint="Use Lanna on a phone or iPad over your own Tailscale network. Until you turn it on, only this computer can open the app."
						testid="section-devices"
					>
						<DevicesSection />
					</SettingsSection>
				),
			},
			{
				id: "data",
				label: "Data",
				icon: DatabaseIcon,
				findBy: "storage cache reset start over delete",
				render: () => (
					<>
						<SettingsSection
							title="Data"
							hint="What Lanna keeps on this computer. Clearing the cache leaves your voice clips, progress and backups alone."
							testid="section-storage"
						>
							<StorageSection />
						</SettingsSection>
						<SettingsSection title="Start over" testid="section-reset">
							<ResetSection />
						</SettingsSection>
					</>
				),
			},
			{
				id: "backup",
				label: "Backup",
				icon: CloudUploadIcon,
				findBy: "backup cloudflare r2 bucket s3 cloud sync upload restore folder copy",
				render: () => (
					<SettingsSection
						title="Backup"
						hint="Copies of everything Lanna keeps, in a folder here, in your own Cloudflare R2 bucket, or both."
						testid="section-backup"
					>
						<BackupSection />
					</SettingsSection>
				),
			},
			{
				id: "sources",
				label: "Sources",
				icon: BookMarkedIcon,
				findBy: "credits licenses attribution",
				render: ({ close }) => (
					<SettingsSection
						title="Sources"
						hint="Where the words, sentences, voices, scores and art come from, with the license where one is known."
						testid="section-sources"
					>
						<SourcesSection onNavigate={close} />
					</SettingsSection>
				),
			},
		],
	},
];

const SECTIONS = SECTION_GROUPS.flatMap(({ sections }) => sections);

export function sectionById(id: SectionId): Section {
	return SECTIONS.find((section) => section.id === id)!;
}
