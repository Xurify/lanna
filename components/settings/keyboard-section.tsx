"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { useHoldAccents } from "@/components/hold-accents";
import { Button } from "@/components/ui/button";
import { Keys } from "@/components/ui/keys";
import {
	belongsToLayoutAccent,
	ownShortcuts,
	pressedKeys,
	saveOwnShortcuts,
	SHORTCUTS,
	type KeyAction,
} from "@/src/core";
import { SettingsRow, Toggle } from "./controls.tsx";

const MODIFIERS = ["Control", "Meta", "Alt", "Shift"];

function useOwnShortcuts() {
	const [own, setOwn] = useState<ReturnType<typeof ownShortcuts>>({});
	// localStorage does not exist during server rendering, so it is read after mount.
	useEffect(() => setOwn(ownShortcuts()), []);
	const save = (next: typeof own) => {
		saveOwnShortcuts(next);
		setOwn(next);
	};
	return [own, save] as const;
}

export function KeyboardSection() {
	const [own, save] = useOwnShortcuts();
	const [changing, setChanging] = useState<KeyAction | null>(null);
	const [holdAccents, setHoldAccents] = useHoldAccents();

	const pressed = useEffectEvent((event: KeyboardEvent) => {
		if (!changing || belongsToLayoutAccent(event) || MODIFIERS.includes(event.key)) return;
		event.preventDefault();
		event.stopPropagation();
		if (event.key !== "Escape") save({ ...own, [changing]: pressedKeys(event) });
		setChanging(null);
	});
	useEffect(() => {
		if (!changing) return;
		const listener = (event: KeyboardEvent) => pressed(event);
		window.addEventListener("keydown", listener, true);
		return () => window.removeEventListener("keydown", listener, true);
	}, [changing]);

	return (
		<>
			<SettingsRow
				label="Hold a letter for its accents"
				hint="Opens Lanna's accent picker while you hold a key. It turns itself off when Windows PowerToys Quick Accent or another accent tool types an accented letter."
				testid="kbd-row-hold-accents"
				stack={false}
			>
				<Toggle
					checked={holdAccents}
					onChange={setHoldAccents}
					label="Hold a letter for its accents"
					testid="toggle-hold-accents"
				/>
			</SettingsRow>
			<section aria-label="Shortcuts" className="mt-6 flex flex-col gap-2">
				{SHORTCUTS.map(({ id, label, keys }) => {
					const waiting = changing === id;
					return (
						<SettingsRow key={id} label={label} testid={`kbd-row-${id}`} stack={false}>
							<span className="flex items-center gap-1">
								{waiting ? (
									<span role="status" className="px-2 font-ui text-xs text-teal">
										Press the new keys
									</span>
								) : (
									<Keys keys={own[id] ?? keys} />
								)}
								{own[id] !== undefined && !waiting && (
									<Button
										variant="ghost"
										size="xs"
										onClick={() => save({ ...own, [id]: undefined })}
										className="q-hit text-ink-3"
									>
										Reset
									</Button>
								)}
								<Button
									variant="ghost"
									size="xs"
									aria-label={waiting ? "Cancel" : `Change the keys for: ${label}`}
									onClick={() => setChanging(waiting ? null : id)}
									className="q-hit text-ink-3"
								>
									{waiting ? "Cancel" : "Change"}
								</Button>
							</span>
						</SettingsRow>
					);
				})}
			</section>
			<p className="mt-4 text-xs text-pretty text-ink-3">Your own shortcuts are saved on this device.</p>
		</>
	);
}
