"use client";

import { useEffect, useRef, useState } from "react";
import { HeadphonesIcon, MonitorPlayIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { isDownloadedMediaId, isSpotifyId } from "@/src/core";

// YouTube's maxresdefault thumbnail is 1280×720 and exists only for videos uploaded in HD.
// sddefault (640×480) and hqdefault (480×360) are 4:3, with black bars above and below a 16:9 picture.
const SIZES = ["maxresdefault", "sddefault", "hqdefault"] as const;

// YouTube answers a thumbnail size a video does not have with a 120×90 grey stand-in.
// The stand-in has status 404, but it is a picture, so the browser reports it as loaded.
const STAND_IN_WIDTH = 120;

export function Poster({ id, watched = false, className }: { id: string; watched?: boolean; className?: string }) {
	const spotify = isSpotifyId(id);
	const downloaded = isDownloadedMediaId(id);
	const [at, setAt] = useState({ id, size: 0, loaded: false });
	const size = at.id === id ? at.size : 0;
	const loaded = at.id === id && at.loaded;
	const maxSteps = downloaded ? 1 : SIZES.length;
	const next = () => setAt({ id, size: size + 1, loaded: false });
	const img = useRef<HTMLImageElement>(null);
	const settle = (el: HTMLImageElement) =>
		el.naturalWidth === 0 || (!downloaded && el.naturalWidth <= STAND_IN_WIDTH)
			? next()
			: setAt({ id, size, loaded: true });
	// An image can finish loading before its load listener is attached, so its complete flag is checked.
	useEffect(() => {
		if (img.current?.complete && !loaded) settle(img.current);
	}, [id, size]);
	return (
		<span
			className={cn(
				"relative block aspect-video w-full overflow-hidden bg-well-2 after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:shadow-[inset_0_0_0_1px_oklch(0_0_0/0.1)] dark:after:shadow-[inset_0_0_0_1px_oklch(1_0_0/0.1)]",
				className,
			)}
		>
			{size >= maxSteps ? (
				<span
					className={cn(
						"absolute inset-0 flex items-center justify-center",
						watched ? "text-ink-3" : "bg-teal-wash text-teal-2",
					)}
				>
					{spotify ? (
						<HeadphonesIcon className="size-7" strokeWidth={1.5} />
					) : (
						<MonitorPlayIcon className="size-7" strokeWidth={1.5} />
					)}
				</span>
			) : (
				// next/image needs remote image hosts listed in next.config; a plain img does not.
				// eslint-disable-next-line @next/next/no-img-element
				<img
					ref={img}
					key={`${id}-${size}`}
					src={
						downloaded
							? `/api/watch/audio?id=${encodeURIComponent(id)}&cover=1`
							: `https://i.ytimg.com/vi/${encodeURIComponent(id)}/${SIZES[size]}.jpg`
					}
					alt=""
					loading="lazy"
					decoding="async"
					onError={next}
					onLoad={(e) => settle(e.currentTarget)}
					className={cn(
						"absolute inset-0 size-full object-cover transition-opacity duration-200 motion-reduce:transition-none",
						loaded ? "opacity-100" : "opacity-0",
					)}
				/>
			)}
		</span>
	);
}
