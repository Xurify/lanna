"use client";

import dynamic from "next/dynamic";
import { isValidElement, memo, type ComponentProps, type ReactNode } from "react";
import { cjk } from "@streamdown/cjk";
import remarkBreaks from "remark-breaks";
import { Streamdown, useIsCodeFenceIncomplete, type ExtraProps } from "streamdown";
import { MarkdownLink } from "@/components/markdown-link";
import { SketchFigure } from "@/components/sketch-figure";
import { SpokenPhrase, spokenInOther, spokenText } from "@/components/speech";
import { isPracticeWidget } from "@/src/core";
import { cn } from "@/lib/utils";

const Diagram = dynamic(() => import("@/components/diagram").then((module) => module.Diagram), { ssr: false });
const DeclareWidget = dynamic(() => import("@/components/declare-widget").then((module) => module.DeclareWidget), {
	ssr: false,
});

type Rendered<Tag extends "code" | "table" | "strong" | "blockquote"> = ComponentProps<Tag> & ExtraProps;

function sourceOf(children: ReactNode): string {
	if (isValidElement<{ children?: ReactNode }>(children)) return sourceOf(children.props.children);
	return typeof children === "string" || typeof children === "number" ? String(children) : "";
}

function Code({ children, className, ...rest }: Rendered<"code">) {
	const source = sourceOf(children);
	if ("data-block" in rest)
		return <Fence source={source} language={/language-(\S+)/.exec(className ?? "")?.[1] ?? ""} />;
	const spoken = spokenText(source);
	if (spoken) return <SpokenPhrase text={spoken} />;
	const other = spokenInOther(source);
	if (other) return <SpokenPhrase text={other.text} lang={other.lang} />;
	return <code className="rounded-md bg-well px-1.5 py-0.5 font-mono text-[0.85em]">{children}</code>;
}

function Fence({ source, language }: { source: string; language: string }) {
	const incomplete = useIsCodeFenceIncomplete();
	if (language === "mermaid") return <Diagram source={source} incomplete={incomplete} />;
	if (language === "svg") return <SketchFigure source={source} incomplete={incomplete} />;
	if (language === "declare" || isPracticeWidget(language))
		return <DeclareWidget source={source} mode={language} incomplete={incomplete} />;
	return (
		<pre className="my-4 overflow-x-auto rounded-xl bg-well px-4 py-3 font-mono text-sm leading-relaxed">{source}</pre>
	);
}

function Table({ children }: Rendered<"table">) {
	return (
		<div className="my-5 overflow-x-auto">
			<table className="w-full border-collapse">{children}</table>
		</div>
	);
}

function Strong({ children }: Rendered<"strong">) {
	return <strong>{children}</strong>;
}

function Quote({ children }: Rendered<"blockquote">) {
	return <blockquote className="my-4 border-s-2 border-line-2 ps-4 text-ink-2">{children}</blockquote>;
}

const BLOCKS = { a: MarkdownLink, blockquote: Quote, code: Code, strong: Strong, table: Table };

interface TextNode {
	type: string;
	value?: string;
	children?: TextNode[];
}

// GitHub writes a callout as a quote whose first line is a marker such as [!NOTE].
function withoutCalloutMarkers() {
	return (tree: TextNode) => {
		for (const quote of tree.children ?? []) {
			const first = quote.type === "blockquote" ? quote.children?.[0]?.children?.[0] : undefined;
			if (first?.type === "text") first.value = first.value?.replace(/^\[!\w+\]\s*/, "");
		}
	};
}

// Streamdown's remarkPlugins prop replaces its own plugins, GitHub tables among them; this list runs after them.
const PLUGINS = {
	cjk: { ...cjk, remarkPluginsAfter: [...cjk.remarkPluginsAfter, withoutCalloutMarkers, remarkBreaks] },
};

export const Markdown = memo(function Markdown({ children, className }: { children: string; className?: string }) {
	return (
		<Streamdown
			components={BLOCKS}
			plugins={PLUGINS}
			className={cn("lanna-prose size-full [&>*:first-child]:mt-0 [&>*:last-child]:mb-0", className)}
		>
			{children}
		</Streamdown>
	);
});
