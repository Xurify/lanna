const MARKED_PREFIX_SHARE = 0.9;

export function markedReach(known: readonly boolean[], stops: readonly number[]): number {
	let marked = 0;
	let reach = 0;
	for (let i = 0; i < known.length; i++) {
		if (!known[i]) continue;
		marked++;
		if (marked >= MARKED_PREFIX_SHARE * (i + 1)) reach = i + 1;
	}
	if (reach === 0) return 0;
	const sorted = [...stops].sort((a, b) => a - b);
	return sorted.find((stop) => stop >= reach) ?? reach;
}
