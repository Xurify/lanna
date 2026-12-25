import { cn } from "@/lib/utils";

export function WritingMark({ label, className }: { label: string; className?: string }) {
	return (
		<svg
			viewBox="0 0 24 12"
			role="status"
			aria-label={label}
			className={cn("h-3 w-6 shrink-0 fill-none stroke-current text-teal", className)}
		>
			<path
				className="writing-mark"
				pathLength={1}
				strokeWidth={1.6}
				strokeLinecap="round"
				strokeLinejoin="round"
				d="M1.5 9.5C4.5 9.5 7.5 6 7 3.4C6.7 1.6 4.8 2.2 5.2 5C5.6 8.2 7.4 9.7 9 9.4C11.6 8.9 13.6 5.6 13 3.3C12.6 1.7 10.8 2.3 11.2 5C11.6 8.1 13.3 9.7 15 9.4C17 9 17.6 7.2 18.6 7.2C19.6 7.2 19.2 9.4 22.5 8.6"
			/>
		</svg>
	);
}
