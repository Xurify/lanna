export interface StorageArea {
	id: "clips" | "progress" | "backups";
	label: string;
	path: string;
	bytes: number;
	files: number;
}

export interface StorageReport {
	language: string;
	areas: StorageArea[];
}

export const STORAGE_AREAS: readonly { id: StorageArea["id"]; label: string }[] = [
	{ id: "clips", label: "Voice clips" },
	{ id: "progress", label: "Learning progress" },
	{ id: "backups", label: "Backups" },
];

export function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes || 0))} B`;
	const units = ["KB", "MB", "GB", "TB"];
	let value = bytes / 1024;
	let unit = 0;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit++;
	}
	return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}
