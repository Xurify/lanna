"use client";

import type { ComponentProps } from "react";
import { Modal } from "@/components/ui/modal";
import { FragmentsPanel } from "@/components/watch/fragments";

export function StretchDialog(panel: Omit<ComponentProps<typeof FragmentsPanel>, "plain">) {
	return (
		<Modal
			onClose={panel.onClose}
			label="Pick a stretch of this video"
			testid="watch-stretch-dialog"
			backdropClass="max-sm:items-end max-sm:p-0"
			className="q-card max-h-[90dvh] max-w-2xl overflow-y-auto max-sm:rounded-b-none"
		>
			<FragmentsPanel plain {...panel} />
		</Modal>
	);
}
