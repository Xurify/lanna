import type { ComponentProps } from "react";
import { withCapLabels } from "@/components/ui/cap-label";
import { cn } from "@/lib/utils";

const SHAPE =
	"q-hit inline-flex shrink-0 items-center justify-center rounded-md font-[550] tracking-[-0.005em] whitespace-nowrap outline-none transition-[color,background-color,scale] active:not-disabled:scale-[0.97] focus-visible:ring-[3px] focus-visible:ring-teal/40 disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0";

const LOOK = {
	default:
		"bg-teal text-on-teal shadow-[0_1px_0_rgb(255_255_255/0.12)_inset,0_1px_2px_rgb(10_84_82/0.35)] hover:bg-teal-2",
	outline:
		"bg-card text-foreground shadow-[0_0_0_1px_var(--q-line-2),0_1px_2px_color-mix(in_srgb,var(--q-shadow)_5%,transparent)] hover:bg-well",
	secondary: "bg-well-2 text-foreground hover:bg-well",
	ghost: "text-ink-3 hover:bg-well hover:text-ink-2",
	destructive: "bg-danger text-white hover:bg-danger-hover focus-visible:ring-destructive/30",
	"destructive-soft": "bg-destructive/15 text-destructive hover:bg-destructive/25 focus-visible:ring-destructive/30",
};

const SMALL_ICON = "[&_svg:not([class*='size-'])]:size-3";
const NORMAL_ICON = "[&_svg:not([class*='size-'])]:size-4";

const SIZE = {
	default: `h-9 gap-2 px-4 text-sm has-[>svg]:px-3 ${NORMAL_ICON}`,
	sm: `h-8 gap-1.5 px-3 text-sm has-[>svg]:px-2.5 ${NORMAL_ICON}`,
	xs: `h-6 gap-1 px-2 text-xs has-[>svg]:px-1.5 ${SMALL_ICON}`,
	icon: `size-9 ${NORMAL_ICON}`,
	"icon-sm": `size-8 ${NORMAL_ICON}`,
};

interface ButtonLook {
	variant?: keyof typeof LOOK;
	size?: keyof typeof SIZE;
	className?: string;
}

function buttonClass({ variant = "default", size = "default", className }: ButtonLook): string {
	return cn(SHAPE, LOOK[variant], SIZE[size], className);
}

export function Button({ variant, size, className, children, ...button }: ComponentProps<"button"> & ButtonLook) {
	return (
		<button {...button} className={buttonClass({ variant, size, className })}>
			{withCapLabels(children)}
		</button>
	);
}

export function ButtonLink({ variant, size, className, children, ...link }: ComponentProps<"a"> & ButtonLook) {
	return (
		<a {...link} className={buttonClass({ variant, size, className })}>
			{withCapLabels(children)}
		</a>
	);
}
