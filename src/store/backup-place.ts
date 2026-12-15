import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import { writeFileAtomic } from "./atomic-file.ts";

export const BACKUP_PLACE_FILE = path.join(PATHS.base, "backup-place.json");

interface BackupPlace {
	folder: string | null;
	bucket: boolean;
}

const FIRST_BOOT: BackupPlace = { folder: null, bucket: true };

export function readBackupPlace(): BackupPlace {
	try {
		const raw = JSON.parse(fs.readFileSync(BACKUP_PLACE_FILE, "utf-8")) as {
			folder?: unknown;
			bucket?: unknown;
			destination?: unknown;
		};
		const folder = typeof raw.folder === "string" && raw.folder ? raw.folder : null;
		if (typeof raw.bucket === "boolean") return { folder, bucket: raw.bucket };
		if (raw.destination === "folder") return { folder, bucket: false };
		return { folder: null, bucket: true };
	} catch {
		return { ...FIRST_BOOT };
	}
}

export function writeBackupPlace(place: BackupPlace): void {
	writeFileAtomic(BACKUP_PLACE_FILE, `${JSON.stringify(place, null, "\t")}\n`);
}
