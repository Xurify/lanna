import { cn } from "@/lib/utils";

export const BUTTON =
	"lanna-press inline-flex h-9 items-center justify-center gap-2 rounded-md px-4 font-ui text-sm font-[550] tracking-[-0.005em] q-hit";
export const PRIMARY = cn(
	BUTTON,
	"bg-teal text-on-teal shadow-[inset_0_1px_0_rgb(255_255_255/0.12),0_1px_2px_rgb(10_84_82/0.35)] hover:bg-teal-2 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-teal",
);
export const SECONDARY = cn(
	BUTTON,
	"bg-card px-3.5 text-foreground shadow-[0_0_0_1px_var(--q-line-2),0_1px_2px_color-mix(in_srgb,var(--q-shadow)_5%,transparent)] hover:bg-well disabled:opacity-50",
);
export const QUIET = cn(BUTTON, "px-2.5 text-muted-foreground hover:bg-well hover:text-ink-2 disabled:opacity-50");
export const SMALL = "h-8 rounded-md px-3 text-[13px] q-hit";
export const KBD =
	"inline-flex h-5 items-center rounded-[5px] bg-background px-1.5 font-ui text-xs font-[550] text-ink-3 shadow-[0_0_0_1px_var(--q-line-2),0_1px_0_var(--q-line-2)]";
