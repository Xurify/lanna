import Link from "next/link";
import { ArrowRightIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { LiveAvailability, SpeakScene, TargetLadderView } from "@/src/core";
import { SpeakHeader } from "@/components/speak/speak-header";
import { SPEAK_WAYS, type SpeakWay } from "@/components/speak/speak-ways";
import { TargetLadder } from "@/components/target-ladder";

const FOCUS =
	"outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function blockedNote(way: SpeakWay, live: LiveAvailability): string | null {
	if (way.id !== "live" || live.enabled) return null;
	return live.missing === "language" ? "Not in this language yet" : "Needs an API key";
}

export function SpeakHome({
	live,
	chapterScene,
	initialLadder = null,
}: {
	live: LiveAvailability;
	chapterScene?: Pick<SpeakScene, "id" | "title" | "task">;
	initialLadder?: TargetLadderView | null;
}) {
	const lead = SPEAK_WAYS.find((way) => way.id === (chapterScene ? "tutor" : "solo"))!;
	const rest = chapterScene ? SPEAK_WAYS : SPEAK_WAYS.filter((way) => way.id !== lead.id);
	return (
		<div className="@container mx-auto w-full max-w-4xl px-5 pt-[5vh] pb-24 @md:px-6">
			<SpeakHeader title="Speak" back={{ href: "/", label: "Today" }} />
			<nav aria-label="Ways to speak" className="mt-8 flex flex-col gap-8" data-testid="speak-ways">
				<Link
					href={chapterScene ? `/speak/tutor?scene=${encodeURIComponent(chapterScene.id)}` : lead.href}
					data-testid={chapterScene ? "speak-chapter-scene" : "speak-way-solo"}
					className={cn(
						"group grid grid-cols-1 items-center gap-6 rounded-2xl bg-well/60 p-6 transition-colors hover:bg-well @2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] @2xl:p-8",
						FOCUS,
					)}
				>
					<span className="order-2 min-w-0 @2xl:order-1">
						<span className="block font-ui text-[26px] font-[600] tracking-[-0.025em] text-foreground">
							{chapterScene?.title ?? lead.title}
						</span>
						<span className="mt-2 block max-w-sm font-prose text-[15px] leading-snug text-ink-2">
							{chapterScene?.task ?? lead.line}
						</span>
						<span className="mt-5 inline-flex items-center gap-1.5 font-ui text-sm font-[550] text-teal-2">
							<span className="cap-center">{chapterScene ? "Start this chapter’s scene" : "Choose a topic"}</span>
							<ArrowRightIcon className="size-4 transition-transform pointer-fine:group-hover:translate-x-0.5" />
						</span>
					</span>
					<span className="order-1 mx-auto block w-full max-w-md text-ink-2 transition-colors group-hover:text-foreground @2xl:order-2">
						<lead.Sketch />
					</span>
				</Link>
				<details className="border-t border-line">
					<summary className="cursor-pointer py-4 text-base font-semibold hover:text-teal-2">
						More ways to practice
					</summary>
					<ul className="grid grid-cols-1 gap-6 pt-2 pb-4 @xl:grid-cols-2">
						{rest.map((way) => {
							const note = blockedNote(way, live);
							return (
								<li key={way.id}>
									<Link
										href={way.href}
										data-testid={`speak-way-${way.id}`}
										className={cn("group -m-2 block rounded-xl p-2 transition-colors hover:bg-well/50", FOCUS)}
									>
										<span className="mx-auto block max-w-xs text-ink-2 transition-colors group-hover:text-foreground">
											<way.Sketch />
										</span>
										<span className="mt-2 block font-ui text-[16px] font-[600] tracking-[-0.01em] text-foreground">
											{chapterScene && way.id === "tutor" ? "All tutor scenes" : way.title}
										</span>
										<span className="mt-1 block font-prose text-[13px] leading-snug text-ink-3">{way.line}</span>
										{note && <span className="mt-2 block font-ui text-xs font-[550] text-ink-3">{note}</span>}
									</Link>
								</li>
							);
						})}
					</ul>
				</details>
			</nav>
			{initialLadder && (
				<div id="target-ladder" className="mt-8">
					<TargetLadder kind="speak" targetId={initialLadder.targetId} initial={initialLadder} className="mt-0" />
				</div>
			)}
		</div>
	);
}
