import { ArrowDownIcon } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { StickToBottom, useStickToBottomContext, type StickToBottomContext } from "use-stick-to-bottom";
import { CapLabel } from "@/components/ui/cap-label";
import { cn } from "@/lib/utils";

export type PageScrollHandle = StickToBottomContext;

export function PageScroll({ children, handle }: { children: ReactNode; handle: Ref<PageScrollHandle> }) {
	return (
		<StickToBottom
			role="log"
			initial="instant"
			resize="smooth"
			contextRef={handle}
			className="relative h-full min-w-0 flex-1 overflow-y-hidden"
		>
			{children}
		</StickToBottom>
	);
}

export function PageScrollContent({ children }: { children: ReactNode }) {
	return (
		<StickToBottom.Content scrollClassName="lanna-fade-out" className="flex min-h-full flex-col">
			{children}
		</StickToBottom.Content>
	);
}

export function BackToLatest() {
	const { isAtBottom, scrollToBottom } = useStickToBottomContext();
	return (
		<button
			type="button"
			inert={isAtBottom}
			onClick={() => void scrollToBottom()}
			className={cn(
				"q-hit pointer-events-auto absolute bottom-full left-1/2 mb-3 flex h-8 -translate-x-1/2 items-center gap-1.5 rounded-full bg-card px-3 font-ui text-xs font-medium text-ink-2 shadow-raise transition-[opacity,translate] hover:text-foreground motion-reduce:transition-none",
				isAtBottom && "translate-y-1.5 opacity-0",
			)}
		>
			<ArrowDownIcon className="size-3.5" aria-hidden />
			<CapLabel>Latest</CapLabel>
		</button>
	);
}
