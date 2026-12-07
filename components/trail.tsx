"use client";

/** A Tatra-like skyline: x in 0..1 across, y in 0..1 (0 = the top). The
 *  highest peak sits near the end, where the goal is. */
const RIDGE: Array<[number, number]> = [
	[0, 0.86],
	[0.06, 0.7],
	[0.11, 0.78],
	[0.17, 0.52],
	[0.22, 0.62],
	[0.28, 0.4],
	[0.33, 0.55],
	[0.39, 0.3],
	[0.44, 0.47],
	[0.5, 0.36],
	[0.56, 0.58],
	[0.62, 0.26],
	[0.67, 0.42],
	[0.73, 0.14],
	[0.79, 0.33],
	[0.85, 0.2],
	[0.9, 0.45],
	[0.95, 0.3],
	[1, 0.5],
];

/** The ridge's height at `x`, by straight lines between the points. */
export function ridgeY(x: number): number {
	const t = Math.max(0, Math.min(1, x));
	for (let i = 1; i < RIDGE.length; i++) {
		const [x0, y0] = RIDGE[i - 1]!;
		const [x1, y1] = RIDGE[i]!;
		if (t <= x1) return y0 + ((t - x0) / (x1 - x0)) * (y1 - y0);
	}
	return RIDGE[RIDGE.length - 1]![1];
}
