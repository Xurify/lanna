"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { AppSidebar } from "@/components/app/app-sidebar";
import { KeyboardShortcuts } from "@/components/keyboard-shortcuts";
import { JumpProvider } from "@/components/quiet/jump";
import { useServerEvent } from "@/components/server-events";
import { notifySettingsSaved } from "@/components/settings-signal";
import { SettingsDialogProvider } from "@/components/settings/settings-context";
import { stopPageSpeech } from "@/components/speech-control";
import { PhraseLoopProvider } from "@/components/words/phrase-loop-context";
import { SelectionWordBankTrigger } from "@/components/words/selection-word-bank-trigger";

const PAGES_OUTSIDE_THE_APP = ["/pair", "/login"];

export function AppShell({ children }: { children: ReactNode }) {
	const pathname = usePathname();
	useEffect(() => stopPageSpeech(), [pathname]);
	useServerEvent("subscriptions-changed", () => notifySettingsSaved("keys"));

	if (PAGES_OUTSIDE_THE_APP.includes(pathname)) return children;
	return (
		<SettingsDialogProvider>
			<JumpProvider>
				<AppSidebar />
				<div className="flex min-w-0 flex-1 flex-col">
					<PhraseLoopProvider>
						<main className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable] has-[[data-own-scroll]]:[scrollbar-gutter:auto] [&_[data-own-scroll]]:h-full">
							<div className="lanna-drag sticky top-0 -mb-13 h-13" aria-hidden="true" />
							{children}
						</main>
					</PhraseLoopProvider>
				</div>
				<SelectionWordBankTrigger />
				<KeyboardShortcuts />
			</JumpProvider>
		</SettingsDialogProvider>
	);
}
