"use client";

import dynamic from "next/dynamic";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { SectionId } from "./settings-dialog.tsx";

const DialogContext = createContext<{ open: (section?: string, row?: string) => void }>({ open: () => {} });

export function preloadSettingsDialog() {
	void import("./settings-dialog.tsx");
}

const SettingsDialogOpen = dynamic(() => import("./settings-dialog.tsx").then((m) => m.SettingsDialogOpen), {
	ssr: false,
});

export function SettingsDialogProvider({ children }: { children: React.ReactNode }) {
	const [show, setShow] = useState(false);
	const [landOn, setLandOn] = useState<SectionId | null>(null);
	const [landOnRow, setLandOnRow] = useState<string | null>(null);
	const open = useCallback((section?: string, row?: string) => {
		setLandOn(section ? (section as SectionId) : null);
		setLandOnRow(row ?? null);
		setShow(true);
	}, []);
	useEffect(() => window.lanna?.onOpenSettings?.((section) => open(section)), [open]);
	return (
		<DialogContext.Provider value={{ open }}>
			{children}
			{show && <SettingsDialogOpen onClose={() => setShow(false)} initialSection={landOn} initialRow={landOnRow} />}
		</DialogContext.Provider>
	);
}

export function useSettingsDialog() {
	return useContext(DialogContext);
}
