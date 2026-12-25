"use client";

import { CloseButton } from "@/components/ui/form-dialog";
import { Modal } from "@/components/ui/modal";
import type { AttachedImage } from "@/src/core";

export function learnerImageSrc(img: AttachedImage): string {
	const fileName = img.path.split(/[/\\]/).pop() ?? img.name;
	return `/api/learner-images?file=${encodeURIComponent(fileName)}`;
}

export function ImageViewer({ src, name, onClose }: { src: string | null; name: string; onClose: () => void }) {
	if (src === null) return null;
	return (
		<Modal
			onClose={onClose}
			label={name}
			testid="image-viewer"
			backdropClass="bg-black/80 p-6 max-sm:p-3"
			className="flex w-auto max-w-full flex-col items-center gap-2"
		>
			{/* eslint-disable-next-line @next/next/no-img-element */}
			<img
				src={src}
				alt={name}
				className="max-h-[calc(100dvh-6rem)] max-w-[calc(100vw-3rem)] rounded-lg object-contain shadow-raise-hi outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
			/>
			<div className="flex max-w-full items-center gap-2 font-ui text-sm text-white/80">
				<span className="truncate">{name}</span>
				<CloseButton onClose={onClose} className="text-white/80 hover:bg-white/10 hover:text-white" />
			</div>
		</Modal>
	);
}
