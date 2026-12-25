import type { CallUsage } from "./chat.ts";

// The app stopped writing job files in 2026-12; saved ones still count toward spending.
export interface PastJob {
	id: string;
	kind: "research" | "visual" | "pdf";
	chatId: string;
	updatedAt: string;
	usage?: PastJobUsage;
}

export interface PastJobUsage extends CallUsage {
	model: string;
	steps: number;
	calls?: CallUsage[];
}

export interface ResearchResult {
	brief: string;
	sources: { title: string; url: string }[];
}

export interface PdfResult {
	path: string;
	question: string;
	brief: string;
	pagesRead: number[];
	pagesConsulted: number[];
}
