"use client";

import { blurAfterPointerClick } from "@/components/focus-hygiene";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { ChevronDownIcon } from "lucide-react";
import { BrailleSpinner } from "@/components/braille-spinner";
import type { ComponentProps, ReactNode } from "react";
import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Streamdown } from "streamdown";

import { streamdownPlugins } from "./message";
import { mdComponents } from "@/components/md-blocks";
import { Shimmer } from "./shimmer";

function useOpenState(
	open: boolean | undefined,
	defaultOpen: boolean,
	onChange: ((open: boolean) => void) | undefined,
): [boolean, (next: boolean) => void] {
	const [uncontrolled, setUncontrolled] = useState(defaultOpen);
	const controlled = open !== undefined;
	const value = controlled ? open : uncontrolled;
	const setValue = useCallback(
		(next: boolean) => {
			if (next === value) return;
			if (!controlled) setUncontrolled(next);
			onChange?.(next);
		},
		[controlled, onChange, value],
	);
	return [value, setValue];
}

interface ReasoningContextValue {
	isStreaming: boolean;
	isOpen: boolean;
	setIsOpen: (open: boolean) => void;
}

const ReasoningContext = createContext<ReasoningContextValue | null>(null);

const useReasoning = () => {
	const context = useContext(ReasoningContext);
	if (!context) {
		throw new Error("Reasoning components must be used within Reasoning");
	}
	return context;
};

type ReasoningProps = ComponentProps<typeof Collapsible> & {
	isStreaming?: boolean;
	open?: boolean;
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
};

const AUTO_CLOSE_DELAY = 1000;

export const Reasoning = memo(
	({ className, isStreaming = false, open, defaultOpen, onOpenChange, children, ...props }: ReasoningProps) => {
		const resolvedDefaultOpen = defaultOpen ?? false;

		const [isOpen, setIsOpen] = useOpenState(open, resolvedDefaultOpen, onOpenChange);
		const hasEverStreamedRef = useRef(isStreaming);
		const [hasAutoClosed, setHasAutoClosed] = useState(false);

		useEffect(() => {
			if (hasEverStreamedRef.current && !isStreaming && isOpen && !hasAutoClosed) {
				const timer = setTimeout(() => {
					setIsOpen(false);
					setHasAutoClosed(true);
				}, AUTO_CLOSE_DELAY);

				return () => clearTimeout(timer);
			}
		}, [isStreaming, isOpen, setIsOpen, hasAutoClosed]);

		const handleOpenChange = useCallback(
			(newOpen: boolean) => {
				setIsOpen(newOpen);
			},
			[setIsOpen],
		);

		const contextValue = useMemo(() => ({ isOpen, isStreaming, setIsOpen }), [isOpen, isStreaming, setIsOpen]);

		return (
			<ReasoningContext.Provider value={contextValue}>
				<Collapsible
					className={cn("not-prose mb-4", className)}
					onOpenChange={handleOpenChange}
					open={isOpen}
					{...props}
				>
					{children}
				</Collapsible>
			</ReasoningContext.Provider>
		);
	},
);

type ReasoningTriggerProps = ComponentProps<typeof CollapsibleTrigger> & {
	getThinkingMessage?: (isStreaming: boolean) => ReactNode;
};

const defaultGetThinkingMessage = (isStreaming: boolean) => {
	if (isStreaming) {
		return <Shimmer duration={1}>Thinking…</Shimmer>;
	}
	return <p>Tutor’s thinking</p>;
};

export const ReasoningTrigger = memo(
	({ className, children, getThinkingMessage = defaultGetThinkingMessage, ...props }: ReasoningTriggerProps) => {
		const { isStreaming, isOpen } = useReasoning();

		return (
			<CollapsibleTrigger
				className={cn(
					"flex w-full items-center gap-2 text-muted-foreground text-xs font-medium transition-colors hover:text-foreground",
					className,
				)}
				{...props}
				onClick={(e) => blurAfterPointerClick(e)}
			>
				{children ?? (
					<>
						{isStreaming && <BrailleSpinner label="Thinking" />}
						{getThinkingMessage(isStreaming)}
						<ChevronDownIcon className={cn("size-4 transition-transform", isOpen ? "rotate-180" : "rotate-0")} />
					</>
				)}
			</CollapsibleTrigger>
		);
	},
);

type ReasoningContentProps = ComponentProps<typeof CollapsibleContent> & {
	children: string;
};

export const ReasoningContent = memo(({ className, children, ...props }: ReasoningContentProps) => (
	<CollapsibleContent
		className={cn(
			"mt-4 text-sm text-muted-foreground outline-none data-[state=open]:animate-[lanna-card-enter_var(--dur-fast)_var(--ease-out)_both]",
			className,
		)}
		{...props}
	>
		<Streamdown components={mdComponents} plugins={streamdownPlugins}>
			{children}
		</Streamdown>
	</CollapsibleContent>
));

Reasoning.displayName = "Reasoning";
ReasoningTrigger.displayName = "ReasoningTrigger";
ReasoningContent.displayName = "ReasoningContent";
