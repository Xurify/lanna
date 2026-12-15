"use client";

import { cn } from "@/lib/utils";
import { cjk } from "@streamdown/cjk";

import type { ComponentProps, HTMLAttributes } from "react";
import type { LannaViewMessage } from "@/src/core";
import { memo } from "react";
import remarkBreaks from "remark-breaks";
import { Streamdown, type PluginConfig } from "streamdown";
import { mdComponents } from "@/components/md-blocks";

type MessageProps = HTMLAttributes<HTMLDivElement> & {
	from: LannaViewMessage["role"];
};

export const Message = ({ className, from, ...props }: MessageProps) => (
	<div
		data-word-lookup-enabled={from === "assistant" ? "true" : undefined}
		className={cn(
			"group flex w-full max-w-[95%] flex-col gap-2",
			from === "user" ? "is-user ml-auto justify-end" : "is-assistant",
			className,
		)}
		{...props}
	/>
);

type MessageContentProps = HTMLAttributes<HTMLDivElement>;

export const MessageContent = ({ children, className, ...props }: MessageContentProps) => (
	<div
		className={cn(
			"is-user:dark flex w-fit min-w-0 max-w-full flex-col gap-2 overflow-hidden text-[15px]",
			"group-[.is-user]:ml-auto group-[.is-user]:rounded-xl group-[.is-user]:bg-well group-[.is-user]:px-4 group-[.is-user]:py-3 group-[.is-user]:text-foreground",
			"group-[.is-assistant]:text-foreground",
			className,
		)}
		{...props}
	>
		{children}
	</div>
);

type MessageResponseProps = ComponentProps<typeof Streamdown>;

// Streamdown's bare remarkPlugins prop replaces its default plugins (remark-gfm, codeMeta).
export const streamdownPlugins = {
	cjk: {
		...cjk,
		remarkPluginsAfter: [...cjk.remarkPluginsAfter, remarkBreaks],
	},
} satisfies PluginConfig;

export const MessageResponse = memo(
	({ className, children, ...props }: MessageResponseProps) => {
		return (
			<Streamdown
				className={cn(
					// Unlayered CSS beats Tailwind's layered utilities such as text-sm regardless of specificity.
					"lanna-prose size-full [&>*:first-child]:mt-0 [&>*:last-child]:mb-0",
					className,
				)}
				components={mdComponents}
				plugins={streamdownPlugins}
				{...props}
			>
				{children}
			</Streamdown>
		);
	},
	(prevProps, nextProps) =>
		prevProps.children === nextProps.children && nextProps.isAnimating === prevProps.isAnimating,
);

MessageResponse.displayName = "MessageResponse";

export function ToolContentResponse({ children, ...props }: MessageResponseProps) {
	return <MessageResponse {...props}>{children}</MessageResponse>;
}
