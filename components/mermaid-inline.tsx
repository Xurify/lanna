"use client";

import { useEffect, useRef, useState } from "react";
import { CheckIcon, CopyIcon, MaximizeIcon } from "lucide-react";
import { useIsCodeFenceIncomplete } from "streamdown";
import { cn } from "@/lib/utils";
import { MERMAID_FONT_SIZE, renderMermaid } from "@/components/mermaid-render";
import { MermaidError } from "@/components/mermaid-error";
import { blurAfterPointerClick } from "@/components/focus-hygiene";
import { chartSize, useSessionMermaid } from "@/components/session-mermaid-context";
import { Hint } from "@/components/ui/hint";

async function copyMermaidSource(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		try {
			const textarea = document.createElement("textarea");
			textarea.value = text;
			textarea.setAttribute("readonly", "");
			textarea.style.position = "fixed";
			textarea.style.opacity = "0";
			document.body.appendChild(textarea);
			textarea.select();
			const ok = document.execCommand("copy");
			textarea.remove();
			return ok;
		} catch {
			return false;
		}
	}
}

export function MermaidInline({ chart }: { chart: string }) {
	const [svg, setSvg] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [attempt, setAttempt] = useState(0);
	const [copied, setCopied] = useState(false);
	const timerRef = useRef<number | undefined>(undefined);
	const overlay = useSessionMermaid();
	const incomplete = useIsCodeFenceIncomplete();
	const holderRef = useRef<HTMLDivElement>(null);
	const [capW, setCapW] = useState<number | null>(null);

	useEffect(() => () => window.clearTimeout(timerRef.current), []);

	useEffect(() => {
		if (!svg || !holderRef.current) return;
		const fontSize = Number.parseFloat(getComputedStyle(holderRef.current).fontSize);
		if (!Number.isFinite(fontSize) || fontSize <= 0) return;
		const { w } = chartSize(svg);
		setCapW((w * fontSize) / MERMAID_FONT_SIZE);
	}, [svg]);

	useEffect(() => {
		if (incomplete) return;
		let cancelled = false;
		setSvg(null);
		setError(null);
		renderMermaid(chart)
			.then((rendered) => {
				if (!cancelled) setSvg(rendered);
			})
			.catch((err) => {
				if (!cancelled) setError(err instanceof Error ? err.message : String(err));
			});
		return () => {
			cancelled = true;
		};
	}, [chart, attempt, incomplete]);

	if (incomplete || (svg === null && error === null)) {
		return (
			<div data-testid="md-mermaid" className="my-4 flex justify-center p-4" aria-busy="true">
				<span className="inline-block size-4 animate-spin rounded-full border border-current border-b-2 text-muted-foreground" />
			</div>
		);
	}
	if (error !== null) {
		return <MermaidError chart={chart} error={error} retry={() => setAttempt((count) => count + 1)} />;
	}
	return (
		<div
			data-testid="md-mermaid"
			data-streamdown="mermaid"
			data-no-word-lookup="true"
			className="group/md relative my-4 select-none"
		>
			<div
				ref={holderRef}
				className="mx-auto flex w-full justify-center"
				style={capW === null ? undefined : { maxWidth: `${capW}px` }}
				dangerouslySetInnerHTML={{ __html: svg ?? "" }}
			/>
			<div className="absolute top-0 right-0 flex items-start gap-0.5">
				<span className={cn("relative inline-flex")}>
					<button
						type="button"
						aria-label="Copy diagram source"
						data-testid="md-copy"
						className="flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/md:opacity-100"
						onClick={(event) => {
							blurAfterPointerClick(event);
							void copyMermaidSource(chart).then((ok) => {
								if (!ok) return;
								setCopied(true);
								window.clearTimeout(timerRef.current);
								timerRef.current = window.setTimeout(() => setCopied(false), 1500);
							});
						}}
					>
						{copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
					</button>
				</span>
				{overlay && (
					<Hint label="Open full-screen" side="bottom">
						<button
							type="button"
							aria-label="Expand diagram"
							data-testid="md-mermaid-expand"
							className="flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground group-hover/md:opacity-100 focus-visible:opacity-100"
							onClick={(event) => {
								blurAfterPointerClick(event);
								overlay.openMermaid(chart);
							}}
						>
							<MaximizeIcon className="size-3.5" />
						</button>
					</Hint>
				)}
			</div>
		</div>
	);
}
