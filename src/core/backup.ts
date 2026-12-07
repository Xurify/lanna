// An R2 object's etag is the MD5 of the file when it was uploaded in one request (developers.cloudflare.com/r2/objects/upload-objects).

export interface BackupCounts {
	files: number;
	bytes: number;
}

export type BackupAreaId = "audio" | "languages" | "profiles" | "backups" | "other";

export const BACKUP_AREAS: readonly { id: BackupAreaId; label: string }[] = [
	{ id: "audio", label: "Voice clips" },
	{ id: "languages", label: "Language data" },
	{ id: "profiles", label: "Learning progress" },
	{ id: "backups", label: "Backups" },
	{ id: "other", label: "Everything else" },
];

export interface BackupArea {
	id: BackupAreaId;
	here: BackupCounts;
}

export function backupAreaOf(relative: string): BackupAreaId {
	const cut = relative.indexOf("/");
	const top = cut === -1 ? "" : relative.slice(0, cut);
	return BACKUP_AREAS.some((area) => area.id === top) ? (top as BackupAreaId) : "other";
}

export type BackupPlaceId = "folder" | "cloudflare";

export interface BackupCheck {
	at: string;
	copy: BackupCounts;
	toUpload: BackupCounts;
	toRestore: BackupCounts;
	error?: string;
}

export interface BackupHere {
	at: string;
	counts: BackupCounts;
	areas: BackupArea[];
}

export interface BackupJob {
	action: "upload" | "restore";
	place: BackupPlaceId;
	total: number;
	done: number;
	failed: number;
	startedAt: string;
	finishedAt?: string;
	error?: string;
}

export interface BackupState {
	folder: string | null;
	suggestedFolder: string;
	bucket: string;
	bucketOn: boolean;
	auth: BackupAuth | null;
	leftOut: string[];
	here: BackupHere | null;
	checks: { folder: BackupCheck | null; cloudflare: BackupCheck | null };
	job: BackupJob | null;
}

export interface BackupAuth {
	via: "wrangler" | "settings" | "env";
	account: string | null;
}

type BackupOutcome = "unchecked" | "unreachable" | "waiting" | "even";

export function backupOutcome(check: BackupCheck | null): BackupOutcome {
	if (!check) return "unchecked";
	if (check.error) return "unreachable";
	return check.toUpload.files > 0 || check.toRestore.files > 0 ? "waiting" : "even";
}
