"use client";

import { useEffect, useState } from "react";
import type { HighlighterCore, LanguageRegistration, ThemedToken } from "shiki/core";
import { cn } from "@/lib/utils";

interface HighlightedCodeBlockProps {
	source: string;
	language: string;
	className?: string;
	isIncomplete?: boolean;
	startLine?: number;
	lineNumbers?: boolean;
}

const LANGUAGE_LOADERS: Record<string, () => Promise<{ default: LanguageRegistration[] }>> = {
	bash: () => import("shiki/langs/bash.mjs"),
	css: () => import("shiki/langs/css.mjs"),
	diff: () => import("shiki/langs/diff.mjs"),
	html: () => import("shiki/langs/html.mjs"),
	javascript: () => import("shiki/langs/javascript.mjs"),
	json: () => import("shiki/langs/json.mjs"),
	jsx: () => import("shiki/langs/jsx.mjs"),
	markdown: () => import("shiki/langs/markdown.mjs"),
	python: () => import("shiki/langs/python.mjs"),
	sql: () => import("shiki/langs/sql.mjs"),
	tsx: () => import("shiki/langs/tsx.mjs"),
	typescript: () => import("shiki/langs/typescript.mjs"),
	xml: () => import("shiki/langs/xml.mjs"),
	yaml: () => import("shiki/langs/yaml.mjs"),
};

const LANGUAGE_ALIASES: Record<string, string> = {
	js: "javascript",
	md: "markdown",
	py: "python",
	sh: "bash",
	shell: "bash",
	ts: "typescript",
	yml: "yaml",
	zsh: "bash",
};

function resolveLanguage(raw: string): string | null {
	const normalized = raw.trim().toLowerCase();
	const mapped = LANGUAGE_ALIASES[normalized] ?? normalized;
	return mapped in LANGUAGE_LOADERS ? mapped : null;
}

let highlighterPromise: Promise<HighlighterCore> | null = null;
const loadedLanguages = new Set<string>();

function getHighlighter(): Promise<HighlighterCore> {
	if (!highlighterPromise) {
		highlighterPromise = Promise.all([
			import("shiki/core"),
			import("shiki/engine/javascript"),
			import("shiki/themes/github-light.mjs"),
			import("shiki/themes/github-dark.mjs"),
		]).then(([core, engine, lightTheme, darkTheme]) =>
			core.createHighlighterCore({
				themes: [lightTheme.default, darkTheme.default],
				langs: [],
				engine: engine.createJavaScriptRegexEngine({ forgiving: true }),
			}),
		);
	}
	return highlighterPromise;
}

async function highlightCode(source: string, language: string): Promise<ThemedToken[][] | null> {
	const resolved = resolveLanguage(language);
	if (!resolved) return null;
	const loader = LANGUAGE_LOADERS[resolved];
	if (!loader) return null;
	const highlighter = await getHighlighter();
	if (!loadedLanguages.has(resolved)) {
		const grammar = await loader();
		await highlighter.loadLanguage(grammar.default);
		loadedLanguages.add(resolved);
	}
	const { tokens } = highlighter.codeToTokens(source, {
		lang: resolved,
		themes: { light: "github-light", dark: "github-dark" },
	});
	return tokens;
}

export function HighlightedCodeBlock({
	source,
	language,
	className,
	startLine,
	lineNumbers = true,
}: HighlightedCodeBlockProps) {
	const [tokens, setTokens] = useState<ThemedToken[][] | null>(null);

	useEffect(() => {
		if (!language) {
			setTokens(null);
			return;
		}
		let cancelled = false;
		void highlightCode(source, language)
			.then((highlighted) => {
				if (!cancelled) setTokens(highlighted);
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, [source, language]);

	if (!tokens) {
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
					{tokens.map((line, lineIndex) => (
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
