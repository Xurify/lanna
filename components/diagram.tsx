"use client";

import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MaximizeIcon, MinusIcon, PlusIcon, XIcon } from "lucide-react";
import { Hint } from "@/components/ui/hint";
import { useDialogKeys } from "@/components/ui/use-dialog-keys";
import { drawDiagram, type DrawnDiagram } from "@/lib/draw-diagram";
import { cn } from "@/lib/utils";

const ZOOM_STEP = 1.25;
const SMALLEST = 0.5;
const LARGEST = 4;

const ICON_BUTTON =
	"q-hit flex size-9 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-well hover:text-foreground disabled:text-ink-4";

export function Diagram({ source, incomplete }: { source: string; incomplete: boolean }) {
	const diagram = useMemo(() => (incomplete ? null : drawDiagram(source)), [source, incomplete]);
	const [closer, setCloser] = useState(false);
	if (incomplete) {
		return (
			<div data-testid="md-diagram" aria-busy="true" className="my-4 flex h-10 items-center text-sm text-ink-3">
				Drawing…
			</div>
		);
	}
	if (!diagram) {
		return (
			<p data-testid="md-diagram-failed" className="my-4 text-sm text-pretty text-ink-3">
				This diagram could not be shown.
			</p>
		);
	}
	return (
		<figure data-testid="md-diagram" data-no-word-lookup="true" className="my-5 select-none">
			<div
				className="mx-auto w-full"
				style={{ maxWidth: diagram.width }}
				dangerouslySetInnerHTML={{ __html: diagram.svg }}
			/>
			<figcaption className="mt-1 flex justify-center">
				<button
					type="button"
					onClick={() => setCloser(true)}
					className="q-hit rounded-md px-2 py-1 font-ui text-xs text-ink-3 transition-colors hover:text-foreground"
				>
					Look closer
				</button>
			</figcaption>
			{closer && <DiagramViewer diagram={diagram} onClose={() => setCloser(false)} />}
		</figure>
	);
}

function DiagramViewer({ diagram, onClose }: { diagram: DrawnDiagram; onClose: () => void }) {
	const panelRef = useRef<HTMLDivElement>(null);
	const [zoom, setZoom] = useState(1);
	useDialogKeys(panelRef, onClose);
	const change = (factor: number) => setZoom((now) => Math.min(LARGEST, Math.max(SMALLEST, now * factor)));
	return createPortal(
		<div
			ref={panelRef}
			role="dialog"
			aria-modal="true"
			aria-label="Diagram"
			data-testid="diagram-viewer"
			className="fixed inset-0 z-50 flex flex-col bg-background text-foreground"
		>
			<div className="flex items-center justify-end gap-1 px-4 py-3">
				<Hint label="Smaller" side="bottom">
					<button
						type="button"
						aria-label="Smaller"
						disabled={zoom <= SMALLEST}
						onClick={() => change(1 / ZOOM_STEP)}
						className={ICON_BUTTON}
					>
						<MinusIcon className="size-4" />
					</button>
				</Hint>
				<Hint label="Fit the window" side="bottom">
					<button type="button" aria-label="Fit the window" onClick={() => setZoom(1)} className={ICON_BUTTON}>
						<MaximizeIcon className="size-4" />
					</button>
				</Hint>
				<Hint label="Larger" side="bottom">
					<button
						type="button"
						aria-label="Larger"
						disabled={zoom >= LARGEST}
						onClick={() => change(ZOOM_STEP)}
						className={ICON_BUTTON}
					>
						<PlusIcon className="size-4" />
					</button>
				</Hint>
				<Hint label="Close" binding="escape" side="bottom">
					<button type="button" aria-label="Close" onClick={onClose} className={cn(ICON_BUTTON, "ms-2")}>
						<XIcon className="size-4" />
					</button>
				</Hint>
			</div>
			<div className="flex min-h-0 flex-1 overflow-auto px-4 pb-4">
				<div
					className="m-auto shrink-0 [&_svg]:h-auto [&_svg]:w-full"
					style={{
						width: `calc(min(100%, (100dvh - 6rem) * ${diagram.width / diagram.height}) * ${zoom})`,
					}}
					dangerouslySetInnerHTML={{ __html: diagram.svg }}
				/>
			</div>
		</div>,
		document.body,
	);
}
