import { showKeys } from "@/src/core";

export function Keys({ keys }: { keys: string }) {
	return (
		<kbd className="rounded-md border border-line-2 bg-background px-1.5 py-0.5 font-ui text-xs text-foreground">
			{showKeys(keys)}
		</kbd>
	);
}
