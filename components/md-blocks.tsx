"use client";

import dynamic from "next/dynamic";
import { cloneElement, isValidElement, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { extractTableDataFromElement, tableDataToMarkdown, useIsCodeFenceIncomplete } from "streamdown";
import type { ExtraProps } from "streamdown";
import { SpokenPhrase, spokenInOther, spokenText } from "@/components/speech";
import { SketchFigure } from "@/components/sketch-figure";
import { HighlightedCodeBlock } from "@/components/highlighted-code-block";
import { isPracticeWidget } from "@/src/core";
import { blurAfterPointerClick } from "@/components/focus-hygiene";

const MermaidInline = dynamic(() => import("@/components/mermaid-inline").then((module) => module.MermaidInline), {
	ssr: false,
});
const DeclareWidget = dynamic(() => import("@/components/declare-widget").then((module) => module.DeclareWidget), {
	ssr: false,
});

// Electron denies permission requests by default, so navigator.clipboard.writeText needs clipboard-sanitized-write granted.
// Browsers with a stale or absent Clipboard API reject writeText.
async function copyText(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {}
	try {
		const ta = document.createElement("textarea");
		ta.value = text;
		ta.setAttribute("readonly", "");
		ta.style.position = "fixed";
		ta.style.opacity = "0";
		document.body.appendChild(ta);
		ta.select();
		const ok = document.execCommand("copy");
		ta.remove();
		return ok;
	} catch {
		return false;
	}
}

function CopyCorner({ getText, label, className }: { getText: () => string; label: string; className?: string }) {
	const [copied, setCopied] = useState(false);
	const timerRef = useRef<number | undefined>(undefined);
	useEffect(() => () => window.clearTimeout(timerRef.current), []);
	return (
		<span className={cn("relative inline-flex", className)}>
			<button
				type="button"
				aria-label={label}
				data-testid="md-copy"
				className="flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/md:opacity-100"
				onClick={(e) => {
					blurAfterPointerClick(e);
					void copyText(getText()).then((ok) => {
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
	);
}

export function codeSource(children: ReactNode): string {
	if (typeof children === "string") return children;
	if (typeof children === "number") return String(children);
	if (isValidElement(children)) {
		const inner = (children.props as { children?: ReactNode }).children;
		if (typeof inner === "string") return inner;
	}
	return "";
}

function MarkdownCode(props: ComponentProps<"code"> & ExtraProps) {
	const incomplete = useIsCodeFenceIncomplete();
	const { children, className, node, ...rest } = props;

	if (!("data-block" in props)) {
		const spoken = spokenText(codeSource(children));
		if (spoken) return <SpokenPhrase text={spoken} />;
		const other = spokenInOther(codeSource(children));
		if (other) return <SpokenPhrase text={other.text} lang={other.lang} />;
		return (
			<code
				className={cn("rounded bg-muted px-1.5 py-0.5 font-mono text-sm", className)}
				data-streamdown="inline-code"
				{...rest}
			>
				{children}
			</code>
		);
	}

	const language = /language-([^\s]+)/.exec(className ?? "")?.[1] ?? "";
	const meta = (node?.properties?.metastring as string | undefined) ?? "";
	const source = codeSource(children);

	if (language === "mermaid") return <MermaidInline chart={source} />;
	if (language === "svg") return <SketchFigure source={source} incomplete={incomplete} />;
	if (language === "declare" || isPracticeWidget(language))
		return <DeclareWidget source={source} mode={language} incomplete={incomplete} />;

	const startMatch = /startLine=(\d+)/.exec(meta);
	const startLine = startMatch ? Number.parseInt(startMatch[1]!, 10) : undefined;
	const lineNumbers = !/\bnoLineNumbers\b/.test(meta);
	return (
		<div className="group/md relative" data-testid="md-code">
			<CopyCorner className="absolute top-1.5 right-2 z-10" getText={() => source} label="Copy code" />
			<HighlightedCodeBlock
				source={source}
				language={language}
				className={className}
				isIncomplete={incomplete}
				startLine={startLine !== undefined && startLine >= 1 ? startLine : undefined}
				lineNumbers={lineNumbers}
			/>
		</div>
	);
}

const ALERT_MARKER_RE = /^\[!(note|tip|important|warning|caution)\][ \t]*(?:\n|$)/i;

interface ParsedAlert {
	kind: string;
	children: ReactNode;
}

const significant = (c: ReactNode) =>
	c !== null && c !== undefined && c !== "" && !(typeof c === "string" && c.trim() === "");

// Streamdown wraps each Markdown block in its own styled component, so the element's React type is not the raw tag name.
function markdownTag(el: React.ReactElement): string | null {
	if (typeof el.type === "string") return el.type;
	const node = (el.props as { node?: { tagName?: string } }).node;
	return node?.tagName ?? null;
}

export function parseAlertMarker(children: ReactNode): ParsedAlert | null {
	const list = Array.isArray(children) ? children : [children];
	const para = list.find(significant);
	if (!isValidElement(para) || markdownTag(para) !== "p") return null;
	const inner = (para.props as { children?: ReactNode }).children;
	const innerList = Array.isArray(inner) ? inner : [inner];
	const lead = innerList.find(significant);
	if (typeof lead !== "string") return null;
	const match = ALERT_MARKER_RE.exec(lead);
	if (!match) return null;
	const kind = match[1]!.toLowerCase();
	const stripped = lead.slice(match[0].length);
	const leadIdxInner = innerList.indexOf(lead);
	const hasFollowing = innerList.some((c, i) => i > leadIdxInner && significant(c));
	let rebuiltPara: ReactNode = null;
	if (stripped.trim() !== "" || hasFollowing) {
		let rest = innerList.map((c) => (c === lead ? (stripped === "" ? null : stripped) : c));
		if (stripped === "") {
			while (rest.length && (rest[0] === null || (isValidElement(rest[0]) && markdownTag(rest[0]) === "br")))
				rest = rest.slice(1);
		}
		rebuiltPara = cloneElement(para, {}, ...rest);
	}
	const leadIdx = list.indexOf(para);
	const restChildren = [...list.slice(0, leadIdx), ...(rebuiltPara ? [rebuiltPara] : []), ...list.slice(leadIdx + 1)];
	return { kind, children: restChildren };
}

function MarkdownBlockquote(props: ComponentProps<"blockquote"> & ExtraProps) {
	const { children, node: _node, ...rest } = props;
	const alert = parseAlertMarker(children);
	if (!alert) {
		// Streamdown's own blockquote component carries the styling; overriding blockquote replaces it.
		// A bare <blockquote> renders unstyled, so the classes below copy Streamdown's defaults.
		return (
			<blockquote
				{...rest}
				className="my-4 border-l-4 border-muted-foreground/30 pl-4 text-muted-foreground italic"
				data-streamdown="blockquote"
			>
				{children}
			</blockquote>
		);
	}
	return (
		<div
			data-testid="md-callout"
			data-alert-kind={alert.kind}
			className="my-4 w-fit max-w-full border border-white px-4 py-3 [&> :first-child]:mt-0 [&> :last-child]:mb-0"
		>
			{alert.children}
		</div>
	);
}

function MarkdownTable(props: ComponentProps<"table"> & ExtraProps) {
	const { children, node: _node, ...rest } = props;
	const ref = useRef<HTMLTableElement>(null);
	return (
		<div className="group/md relative my-4" data-testid="md-table">
			<CopyCorner
				className="absolute top-1 right-1 z-10"
				label="Copy table"
				getText={() => (ref.current ? tableDataToMarkdown(extractTableDataFromElement(ref.current)) : "")}
			/>
			<div className="overflow-x-auto">
				<table
					ref={ref}
					// Streamdown's table cells pin their own text-sm (12.5px) size unless overridden.
					className="w-full border-collapse"
					data-streamdown="table"
					{...rest}
				>
					{children}
				</table>
			</div>
		</div>
	);
}

// Streamdown renders bold as <span class="font-semibold" data-streamdown="strong">, not a strong element,
// while it leaves em native.
function MarkdownStrong(props: ComponentProps<"strong"> & ExtraProps) {
	const { children, className, node: _node, ...rest } = props;
	return (
		<strong data-streamdown="strong" className={className} {...rest}>
			{children}
		</strong>
	);
}

export const mdComponents = {
	code: MarkdownCode,
	table: MarkdownTable,
	strong: MarkdownStrong,
	blockquote: MarkdownBlockquote,
};
