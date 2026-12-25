"use client";

import { useEffect, useEffectEvent } from "react";

type SettingsSection =
	| "general"
	| "keys"
	| "transcription"
	| "models"
	| "tools"
	| "appearance"
	| "notifications"
	| "alarm";
type SavedListener = (section: SettingsSection) => void;

const listeners = new Set<SavedListener>();

export function notifySettingsSaved(section: SettingsSection): void {
	for (const listener of listeners) listener(section);
}

export function onSettingsSaved(listener: SavedListener): () => void {
	listeners.add(listener);
	return () => void listeners.delete(listener);
}

export function useSettingsSaved(onSaved: SavedListener): void {
	const saved = useEffectEvent(onSaved);
	useEffect(() => onSettingsSaved((section) => saved(section)), []);
}
