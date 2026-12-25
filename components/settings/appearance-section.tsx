"use client";

import { useEffect, useState } from "react";
import { applyReadingSize } from "@/lib/reading-size";
import { applyTheme, readThemeChoice, type ThemeChoice } from "@/lib/theme";
import { READING_SIZES, type AppearanceSettings } from "@/src/core";
import { SettingsGroup, SettingsRow, SettingsSegmented } from "./controls.tsx";

const MODES = [
	{ value: "system", label: "System" },
	{ value: "day", label: "Day" },
	{ value: "night", label: "Night" },
] as const;

const SIZES = [
	{ value: 14, label: "Small" },
	{ value: READING_SIZES.standard, label: "Standard" },
	{ value: 18, label: "Large" },
	{ value: 21, label: "Largest" },
] as const;

export function AppearanceSection({
	appearance,
	onChange,
}: {
	appearance: AppearanceSettings | undefined;
	onChange: (next: AppearanceSettings) => void;
}) {
	const [mode, setMode] = useState<ThemeChoice>("system");
	// The server cannot see this device's choice, so the first render has to agree with it.
	useEffect(() => setMode(readThemeChoice()), []);
	const size = appearance?.readingSize ?? READING_SIZES.standard;
	const nearest = SIZES.toSorted((left, right) => Math.abs(left.value - size) - Math.abs(right.value - size))[0]!;

	return (
		<>
			<SettingsGroup label="Light" testid="group-mode">
				<SettingsRow label="Mode" hint="System follows this device." testid="row-mode">
					<SettingsSegmented
						options={MODES}
						value={mode}
						ariaLabel="Mode"
						testid="mode"
						onChange={(next) => {
							setMode(next);
							applyTheme(next);
						}}
					/>
				</SettingsRow>
			</SettingsGroup>
			<SettingsGroup label="Reading" testid="group-reading">
				<SettingsRow label="Text size" hint="In stories, notes and the tutor's replies." testid="row-reading-size">
					<SettingsSegmented
						options={SIZES}
						value={nearest.value}
						ariaLabel="Text size"
						testid="reading-size"
						onChange={(readingSize) => {
							applyReadingSize(readingSize);
							onChange({ readingSize });
						}}
					/>
				</SettingsRow>
				<p
					lang="sk"
					className="rounded-lg px-4 py-3 font-prose text-(length:--lanna-prose-size) leading-relaxed text-pretty text-foreground ring-1 ring-border"
				>
					Ráno pijem kávu a čítam noviny pri okne.
				</p>
			</SettingsGroup>
		</>
	);
}
