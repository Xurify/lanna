"use client";

import dynamic from "next/dynamic";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { SectionId } from "./sections.tsx";

type OpenSettings = (section?: SectionId, row?: string) => void;

const SettingsContext = createContext<{ open: OpenSettings }>({ open: () => {} });

const loadDialog = () => import("./settings-dialog.tsx");
const SettingsDialog = dynamic(() => loadDialog().then((module) => module.SettingsDialog), { ssr: false });

export function preloadSettingsDialog() {
	void loadDialog();
}

export function SettingsDialogProvider({ children }: { children: ReactNode }) {
	const [showing, setShowing] = useState<{ section: SectionId | null; row: string | null } | null>(null);
	const open = useCallback<OpenSettings>(
		(section, row) => setShowing({ section: section ?? null, row: row ?? null }),
		[],
	);
	const close = useCallback(() => setShowing(null), []);
	useEffect(() => window.lanna?.onOpenSettings?.((section) => open(section)), [open]);
	const context = useMemo(() => ({ open }), [open]);
	return (
		<SettingsContext value={context}>
			{children}
			{showing && <SettingsDialog onClose={close} initialSection={showing.section} initialRow={showing.row} />}
		</SettingsContext>
	);
}

export function useSettingsDialog() {
	return useContext(SettingsContext);
}
