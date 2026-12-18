"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MenuIcon } from "lucide-react";
import { useSidebar } from "@/components/sidebar";
import { cn } from "@/lib/utils";
import { useActiveLanguage } from "@/components/speech";
import { CountryFlag } from "@/components/ui/country-flag";

const destinations = [
	["Today", "/"],
	["Path", "/curriculum"],
	["Progress", "/progress"],
] as const;

export function LearningNav() {
	const pathname = usePathname();
	const language = useActiveLanguage();
	const { open, drawer, toggle } = useSidebar();
	return (
		<header
			className={cn(
				"lanna-drag @container sticky top-0 z-10 border-b border-border bg-background",
				open && "md:hidden touch-narrow:block",
			)}
			data-testid={pathname === "/" ? "today-topbar" : undefined}
		>
			<div className="learning-column flex items-center gap-3">
				<button
					type="button"
					aria-label="Open sidebar"
					aria-expanded={drawer}
					onClick={toggle}
					className="lanna-no-drag -ml-3 grid size-11 shrink-0 place-items-center rounded-md text-ink-2 hover:bg-well md:hidden touch-narrow:grid"
				>
					<MenuIcon className="size-5" />
				</button>
				<nav aria-label="Learning" className="lanna-no-drag -ml-2 flex items-center gap-1 sm:-ml-3 sm:gap-2">
					{destinations.map(([label, href]) => (
						<Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className="learning-tab">
							{label}
						</Link>
					))}
				</nav>
				{language && (
					<span className="learning-language ml-auto flex min-w-0 items-center gap-2 text-sm font-medium text-ink-2">
						<CountryFlag lang={language.id} />
						<span className="max-w-32 truncate max-md:sr-only">{language.english}</span>
					</span>
				)}
			</div>
		</header>
	);
}
