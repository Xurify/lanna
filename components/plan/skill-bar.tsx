import { cn } from "@/lib/utils";

export function SkillBar({
	value,
	previous,
	className,
}: {
	value: number | null;
	previous: number | null;
	className: string;
}) {
	return (
		<span aria-hidden className={cn("relative rounded-full bg-[var(--q-line-2)]", className)}>
			{value !== null && (
				<span
					className="block h-full rounded-full bg-teal motion-safe:transition-[width]"
					style={{ width: value + "%" }}
				/>
			)}
			{previous !== null && (
				<span
					className="absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-foreground outline-1 outline-background motion-safe:transition-[left]"
					style={{ left: previous + "%" }}
				/>
			)}
		</span>
	);
}
