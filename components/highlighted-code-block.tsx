"use client";

import { useEffect, useState } from "react";
import type { HighlightResult } from "@streamdown/code";
import type { BundledLanguage } from "shiki";
import { cn } from "@/lib/utils";

interface HighlightedCodeBlockProps {
	source: string;
	language: string;
	className?: string;
	isIncomplete?: boolean;
	startLine?: number;
	lineNumbers?: boolean;
}

export function HighlightedCodeBlock({
	source,
	language,
	className,
	isIncomplete = false,
	startLine,
	lineNumbers = true,
}: HighlightedCodeBlockProps) {
	const [result, setResult] = useState<HighlightResult | null>(null);

	useEffect(() => {
		if (!language) {
			setResult(null);
			return;
		}
		let cancelled = false;
		void import("@streamdown/code")
			.then(({ code: shikiCode }) => {
				if (cancelled || !shikiCode.supportsLanguage(language as BundledLanguage)) return;
				const immediate = shikiCode.highlight(
					{
						code: source,
						language: language as BundledLanguage,
						themes: shikiCode.getThemes(),
						isIncomplete,
					},
					(highlighted) => {
						if (!cancelled) setResult(highlighted);
					},
				);
				if (immediate && !cancelled) setResult(immediate);
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, [source, language, isIncomplete]);

	if (!result) {
		return (
			<div
				data-streamdown="code-block"
				data-language={language || undefined}
				className={cn("overflow-x-auto", className)}
			>
				<pre className="p-4 font-mono text-sm">
					<code>{source}</code>
				</pre>
			</div>
		);
	}

	const firstLine = startLine ?? 1;
	return (
		<div data-streamdown="code-block" data-language={language} className={cn("overflow-x-auto", className)}>
			<pre className="p-4 font-mono text-sm" style={{ counterReset: `line ${firstLine - 1}` }}>
				<code>
					{result.tokens.map((line, lineIndex) => (
						<span key={lineIndex} className={cn("block", lineNumbers && "line")}>
							{line.length === 0
								? "\n"
								: line.map((token, tokenIndex) => (
										<span
											key={tokenIndex}
											style={{
												color: token.color,
												...(token.htmlStyle as Record<string, string> | undefined),
											}}
										>
											{token.content}
										</span>
									))}
						</span>
					))}
				</code>
			</pre>
		</div>
	);
}
