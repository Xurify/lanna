import type { ReactNode } from "react";
import { QIcon } from "@/components/quiet/icon";

export function Fold({ title, children }: { title: string; children: ReactNode }) {
	return (
		<details className="day-details mt-4 border-t border-border pt-3">
			<summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-base font-semibold hover:text-teal-2">
				{title}
				<QIcon name="chev" className="day-caret" />
			</summary>
			{children}
		</details>
	);
}
