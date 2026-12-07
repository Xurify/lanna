"use client";

// In Electron, drag regions are resolved by DOM order, not z-index: a later no-drag element cuts a hole through an earlier drag bar.

import type { ReactNode } from "react";
import { SidebarToggle } from "@/components/sidebar";

export function TopBar({
	drag = true,
	bare = false,
	onMouseDown,
	children,
}: {
	drag?: boolean;
	bare?: boolean;
	onMouseDown?: React.MouseEventHandler<HTMLElement>;
	children?: ReactNode;
}) {
	return (
		<header
			onMouseDown={onMouseDown}
			className={`${drag ? "lanna-drag " : ""}lanna-wco-gutter sticky top-0 z-10 flex h-15 select-none items-center gap-3 bg-background px-3${bare ? "" : " border-b border-border"}`}
		>
			<SidebarToggle />
			{children}
		</header>
	);
}
