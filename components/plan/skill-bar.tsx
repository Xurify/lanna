import type { Skill, SkillScore, SkillWeek } from "@/src/core";
import { cn } from "@/lib/utils";

export function count(s: SkillScore) {
	return `${s.right} of ${s.total}`;
}

export function quantity(n: number, noun: string) {
	return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

export function time(minutes: number) {
	return minutes < 1 ? "<1 min" : `${Math.round(minutes)} min`;
}

export function skillSummary(week: SkillWeek, skill: Skill) {
	const score = week.scores[skill];
	if (score.total) return count(score);
	const e = week.evidence;
	if (!e) return;
	if (skill === "Speaking" && e.speakingMinutes) return time(e.speakingMinutes);
	if (skill === "Listening" && e.listeningMeaning.total) return quantity(e.listeningMeaning.total, "pick");
	if (skill === "Reading") {
		const reads = e.firstReads + e.withLookups.reads + e.rereads.reads;
		if (reads) return quantity(reads, "read");
	}
}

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
					className="absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-foreground outline-1 outline-background motion-safe:transition-[inset-inline-start] rtl:translate-x-1/2"
					style={{ insetInlineStart: previous + "%" }}
				/>
			)}
		</span>
	);
}
