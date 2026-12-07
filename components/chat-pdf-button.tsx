"use client";
import { FileTextIcon, XIcon } from "lucide-react";
import type { AttachedPdf } from "@/src/core";
import { cn } from "@/lib/utils";

export async function uploadLearnerPdf(file: File): Promise<AttachedPdf> {
	const body = new FormData();
	body.append("file", file);
	const res = await fetch("/api/learner-pdfs", { method: "POST", body });
	const data = (await res.json().catch(() => ({}))) as Partial<AttachedPdf> & { message?: string };
	if (!res.ok || !data.path) throw new Error(data.message ?? "The PDF could not be added.");
	return { path: data.path, name: data.name ?? file.name, pages: data.pages ?? 0 };
}

export function DraftPdfChips({
	pdfs,
	onRemove,
	className,
}: {
	pdfs: readonly AttachedPdf[];
	onRemove: (pdf: AttachedPdf) => void;
	className?: string;
}) {
	if (pdfs.length === 0) return null;
	return (
		<ul data-testid="draft-pdfs" className={cn("flex min-w-0 flex-wrap gap-2", className)}>
			{pdfs.map((pdf) => (
				<li
					key={pdf.path}
					title={pdf.path}
					className="flex max-w-full min-w-0 items-center gap-1.5 rounded-md bg-well py-1 pr-1 pl-2.5 font-ui text-[13px] text-ink-2"
				>
					<FileTextIcon className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
					<span className="truncate">{pdf.name}</span>
					<span className="shrink-0 text-ink-3">
						· {pdf.pages} page{pdf.pages === 1 ? "" : "s"}
					</span>
					<button
						type="button"
						onClick={() => onRemove(pdf)}
						aria-label={`Remove ${pdf.name}`}
						className="flex size-5 shrink-0 items-center justify-center rounded text-ink-3 transition-colors hover:bg-well-2 hover:text-foreground"
					>
						<XIcon className="size-3.5" />
					</button>
				</li>
			))}
		</ul>
	);
}
