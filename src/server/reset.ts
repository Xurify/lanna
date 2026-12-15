import fs from "node:fs";
import path from "node:path";
import { activeProfile, PATHS } from "../../config.ts";
import { retryWhileBusy } from "../store/atomic-file.ts";
import { clearAllFileCaches } from "../store/file-cache.ts";

export const BACKUPS_DIR = path.join(PATHS.base, "backups");

export function dataLocations(): { data: string; backups: string; backupCount: number } {
	let backupCount = 0;
	try {
		backupCount = fs.readdirSync(BACKUPS_DIR).length;
	} catch {}
	return { data: PATHS.data, backups: BACKUPS_DIR, backupCount };
}

interface ResetOutcome {
	profile: string;
	backup: string;
}

export function resetProfileData(now = new Date()): ResetOutcome {
	const stamp = now.toISOString().replace(/[:.]/g, "-");
	const backup = path.join(BACKUPS_DIR, `${activeProfile()}-${stamp}`);
	fs.mkdirSync(BACKUPS_DIR, { recursive: true });
	if (fs.existsSync(PATHS.data)) retryWhileBusy(() => fs.renameSync(PATHS.data, backup));
	fs.mkdirSync(PATHS.data, { recursive: true });
	clearAllFileCaches();
	return { profile: activeProfile(), backup };
}
