import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

// iOS Safari zooms the page when a focused field's text is smaller than 16px.
export function Input({ className, ...input }: ComponentProps<"input">) {
	return (
		<input
			{...input}
			className={cn(
				"h-9 w-full min-w-0 rounded-md bg-card px-3 text-sm text-foreground ring-1 ring-line-2 outline-none transition-shadow",
				"placeholder:text-ink-3 focus-visible:ring-2 focus-visible:ring-teal disabled:opacity-50 pointer-coarse:text-[16px]",
				"aria-invalid:ring-2 aria-invalid:ring-miss",
				className,
			)}
		/>
	);
}
