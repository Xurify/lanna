"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ComponentProps, type ReactNode } from "react";
import { ArrowUpRightIcon } from "lucide-react";
import { startTutorChat } from "@/components/lesson/tutor";
import { chatLinkTarget, curriculumUnit, tutorUnitPrompt } from "@/src/core";
import { cn } from "@/lib/utils";

const LINK =
	"font-medium text-teal-2 underline decoration-teal-line decoration-2 underline-offset-4 transition-colors hover:text-teal hover:decoration-teal";

// Streamdown gives a link that is still being written this address.
const UNFINISHED = "streamdown:incomplete-link";

export function MarkdownLink({ href, children }: ComponentProps<"a">) {
	const origin = typeof window === "undefined" ? "http://localhost" : window.location.origin;
	const target = href === UNFINISHED ? ({ kind: "text" } as const) : chatLinkTarget(href, origin);
	switch (target.kind) {
		case "text":
			return <span>{children}</span>;
		case "tutor":
			return <UnitLink unitId={target.unit}>{children}</UnitLink>;
		case "app":
			return (
				<Link href={target.path} data-testid="chat-link" className={LINK}>
					{children}
				</Link>
			);
		case "anchor":
			return (
				<a href={target.href} className={LINK}>
					{children}
				</a>
			);
		case "web":
			return (
				<a
					href={target.href}
					target="_blank"
					rel="noreferrer"
					className={cn(LINK, "inline-flex items-baseline gap-0.5")}
				>
					{children}
					<ArrowUpRightIcon className="size-3.5 self-center" strokeWidth={1.8} aria-hidden="true" />
				</a>
			);
	}
}

function UnitLink({ unitId, children }: { unitId: string; children: ReactNode }) {
	const router = useRouter();
	const [opening, setOpening] = useState(false);
	const unit = curriculumUnit(unitId);
	if (!unit) return <span>{children}</span>;
	const open = () => {
		setOpening(true);
		const chat = { title: unit.title, prompt: tutorUnitPrompt(unit), activity: "tutor", unit: unit.id } as const;
		void startTutorChat(router, chat).catch(() => setOpening(false));
	};
	return (
		<button
			type="button"
			onClick={open}
			disabled={opening}
			data-testid="chat-link"
			className={cn(LINK, "inline cursor-pointer text-start disabled:opacity-60")}
		>
			{children}
		</button>
	);
}
