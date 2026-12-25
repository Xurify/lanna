"use client";

import { BlankPage } from "@/components/blank-page";

export default function PageError({ reset }: { reset: () => void }) {
	return (
		<BlankPage
			testid="page-error"
			title="This page did not open"
			line="Lanna ran into a problem while showing it. Try again, or go back and pick another task."
		>
			<button type="button" onClick={reset} className="q-btn primary">
				Try again
			</button>
		</BlankPage>
	);
}
