export function formatUsd(dollars: number): string {
	return `$${dollars.toFixed(dollars >= 1 ? 2 : 4)}`;
}

const shortNumber = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

export function formatTokens(count: number): string {
	return shortNumber.format(count).replace("K", "k");
}
