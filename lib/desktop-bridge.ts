import type { SectionId } from "@/components/settings/sections";
import type { UpdateState } from "@/components/use-desktop-update";

interface YoutubeConnection {
	available: boolean;
	connected: boolean;
}

export interface DesktopBridge {
	platform?: string;
	expandWindow: () => void;
	setTheme?: (night: boolean) => void;
	onZoom?: (listener: (factor: number) => void) => () => void;
	getZoom?: () => Promise<number>;
	onUpdateStatus?: (listener: (status: UpdateState) => void) => () => void;
	getUpdateState?: () => Promise<UpdateState>;
	checkForUpdates?: () => Promise<void>;
	installUpdate?: () => void;
	onOpenSettings?: (listener: (section: SectionId) => void) => () => void;
	storage?: {
		cacheSize: () => Promise<number>;
		clearCache: () => Promise<number>;
	};
	notifications?: {
		notify: (payload: { id: string; title: string; body: string }) => Promise<boolean>;
		onOpen?: (listener: (id: string) => void) => () => void;
	};
	alarm?: {
		ring: (payload: { title: string; body: string }) => Promise<boolean>;
		stop: () => Promise<boolean>;
		keepAwake: (mode: "off" | "app" | "display") => Promise<boolean>;
	};
	youtube?: {
		status: () => Promise<YoutubeConnection>;
		connect: () => Promise<YoutubeConnection>;
		read: (list: "history" | "recommended" | "subscriptions") => Promise<{ signedIn: boolean; html?: string }>;
		account?: () => Promise<{ signedIn: boolean; text?: string }>;
		disconnect: () => Promise<YoutubeConnection>;
	};
}

declare global {
	interface Window {
		lanna?: DesktopBridge;
	}
}
