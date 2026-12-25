import { useEffect, useRef, type ReactNode } from "react";
import { useStickToBottomContext } from "use-stick-to-bottom";
import { BackToLatest } from "@/components/chat/page-scroll";
import { useWheelForward } from "@/components/chat/use-wheel-forward";

interface DockProps {
	setup: ReactNode;
	composer: ReactNode;
	onHeight: (height: number) => void;
}

export function Dock({ setup, composer, onHeight }: DockProps) {
	const { scrollRef } = useStickToBottomContext();
	const dockRef = useRef<HTMLDivElement>(null);
	useWheelForward(dockRef, scrollRef);
	useEffect(() => {
		const dock = dockRef.current;
		if (!dock) return;
		const observer = new ResizeObserver(() => onHeight(dock.offsetHeight));
		observer.observe(dock);
		return () => observer.disconnect();
	}, [onHeight]);
	return (
		<div ref={dockRef} className="pointer-events-none absolute inset-x-0 bottom-0 pb-5">
			<div className="relative mx-auto w-full max-w-2xl px-4">
				<BackToLatest />
				{setup && <div className="pointer-events-auto mb-2 w-fit">{setup}</div>}
				<div className="pointer-events-auto overflow-hidden rounded-[20px] bg-card shadow-raise-hi outline-1 outline-transparent transition-[outline-color] focus-within:outline-ink-4">
					{composer}
				</div>
			</div>
		</div>
	);
}
