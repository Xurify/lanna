import type { MetadataRoute } from "next";

// On iPhone and iPad, Share > Add to Home Screen opens the page full screen with its name and icons.
export default function manifest(): MetadataRoute.Manifest {
	return {
		name: "Lanna",
		short_name: "Lanna",
		description: "A language tutor: lessons, spaced review, reading and speaking, kept on your own computer.",
		start_url: "/",
		scope: "/",
		display: "standalone",
		orientation: "any",
		background_color: "#ffffff",
		theme_color: "#ffffff",
		icons: [
			{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
			{ src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
			{ src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
		],
	};
}
