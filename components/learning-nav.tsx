"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SidebarToggle } from "@/components/sidebar";
import { useActiveLanguage } from "@/components/speech";
import { CountryFlag } from "@/components/ui/country-flag";
import { cn } from "@/lib/utils";

const destinations = [
	["Today", "/"],
	["Path", "/curriculum"],
	["Progress", "/progress"],
] as const;

export function LearningNav() {
	const pathname = usePathname();
	const language = useActiveLanguage();
	return (
		<header
			className="lanna-drag lanna-wco-gutter sticky top-0 z-10 flex min-h-14 items-center gap-3 border-b border-line bg-background px-3"
			data-testid={pathname === "/" ? "today-topbar" : undefined}
		>
			<SidebarToggle />
			<nav aria-label="Learning" className="lanna-no-drag mx-auto flex items-center gap-2 sm:gap-7">
				{destinations.map(([label, href]) => (
					<Link
						key={href}
						href={href}
						aria-current={pathname === href ? "page" : undefined}
						className={cn(
							"inline-flex min-h-11 items-center rounded-md px-1 text-sm font-[550] hover:text-foreground",
							pathname === href ? "bg-well px-2.5 text-teal-2" : "text-ink-2",
						)}
					>
						{label}
					</Link>
				))}
			</nav>
			{language && (
				<span className="flex items-center gap-2 text-sm font-medium text-ink-2">
					<CountryFlag lang={language.id} />
					<span className="max-w-32 truncate max-md:sr-only">{language.english}</span>
				</span>
			)}
		</header>
	);
}
