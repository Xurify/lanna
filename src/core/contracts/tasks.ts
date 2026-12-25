export interface BackgroundTask {
	id: string;
	kind: "video" | "language";
	title: string;
	step: string;
	status: "running" | "done" | "error";
	startedAt: number;
	finishedAt?: number;
	href?: string;
	error?: string;
	note?: string;
	dismissed?: boolean;
	retry?: { label: string; url: string; transcribe: boolean };
	language?: { id: string; english: string };
}
