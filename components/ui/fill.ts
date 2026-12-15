import type { CSSProperties } from "react";

export function fillStyle(share: number): CSSProperties {
	return { "--fill": Number.isFinite(share) ? Math.min(1, Math.max(0, share)) : 0 } as CSSProperties;
}
