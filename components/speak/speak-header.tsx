import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeftIcon } from "lucide-react";
import { CapLabel } from "@/components/ui/cap-label";

export function SpeakHeader({
	title,
	lead,
	back = { href: "/speak", label: "Speak" },
	titleLang,
}: {
	title: ReactNode;
	lead?: ReactNode;
	back?: { href: string; label: string };
	titleLang?: string;
}) {
	return (
		<header>
			<Link
				href={back.href}
				className="lanna-wco-gutter inline-flex items-center gap-1.5 font-ui text-xs text-muted-foreground hover:text-foreground pointer-coarse:-my-2.5 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
				data-testid="speak-back"
			>
				<ArrowLeftIcon className="size-3.5" />
				<CapLabel>{back.label}</CapLabel>
			</Link>
			<h1 className="q-title mt-1" lang={titleLang}>
				{title}
			</h1>
			{lead && <p className="mt-1 max-w-2xl font-prose text-[15px] text-ink-3">{lead}</p>}
		</header>
	);
}
