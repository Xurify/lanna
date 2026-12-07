import * as React from "react";
import { cn } from "@/lib/utils";

export function IconSwap({
	activeKey,
	icons,
	className,
}: {
	activeKey: string;
	icons: readonly { key: string; icon: React.ReactNode }[];
	className?: string;
}) {
	return (
		<span className={cn("inline-grid place-items-center", className)} aria-hidden="true">
			{icons.map((entry) => {
				const isActive = entry.key === activeKey;
				return (
					<span
						key={entry.key}
						className={cn(
							"col-start-1 row-start-1 inline-flex items-center justify-center transition-[opacity,filter,scale] duration-300 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none",
							isActive ? "scale-100 opacity-100 blur-0" : "pointer-events-none scale-[0.25] opacity-0 blur-[4px]",
						)}
					>
						{entry.icon}
					</span>
				);
			})}
		</span>
	);
}
