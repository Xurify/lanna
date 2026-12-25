import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_SERVER } from "next/constants.js";
import { migrateMediaLibraries } from "./src/store/media-directory.ts";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as {
	version: string;
	homepage: string;
};

const production = process.env.NODE_ENV === "production";

const GOOGLE_AVATAR_HOSTS = [
	"yt3.ggpht.com",
	"yt4.ggpht.com",
	"yt3.googleusercontent.com",
	"yt4.googleusercontent.com",
	"lh3.googleusercontent.com",
	"lh4.googleusercontent.com",
	"lh5.googleusercontent.com",
	"lh6.googleusercontent.com",
];

// Next writes inline scripts for hydration and the theme, and a static header cannot carry the
// per-request nonce that would replace 'unsafe-inline' (that needs the proxy). The directives
// that stop a page from sending data out or loading code from elsewhere are enforced.
const CONTENT_SECURITY_POLICY = [
	"default-src 'self'",
	"script-src 'self' 'unsafe-inline' https://www.youtube.com https://s.ytimg.com",
	"style-src 'self' 'unsafe-inline'",
	`img-src 'self' data: blob: https://i.ytimg.com ${GOOGLE_AVATAR_HOSTS.map((host) => `https://${host}`).join(" ")}`,
	"media-src 'self' blob: data:",
	"font-src 'self' data:",
	// The browser talks to these voice services directly: the Phonic live-call socket and the SDP offer for OpenAI's WebRTC live call.
	"connect-src 'self' wss://api.phonic.ai https://api.openai.com",
	"frame-src 'self' https://www.youtube-nocookie.com https://www.youtube.com",
	"worker-src 'self' blob:",
	"manifest-src 'self'",
	"object-src 'none'",
	"base-uri 'self'",
	"form-action 'self'",
	"frame-ancestors 'none'",
].join("; ");

const SECURITY_HEADERS = [
	{ key: "X-Content-Type-Options", value: "nosniff" },
	{ key: "X-Frame-Options", value: "DENY" },
	{ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
	{ key: "Cross-Origin-Resource-Policy", value: "same-origin" },
	{
		key: "Permissions-Policy",
		value: "camera=(), geolocation=(), microphone=(self), payment=(), usb=(), serial=(), bluetooth=()",
	},
	...(production
		? [
				{ key: "Content-Security-Policy", value: CONTENT_SECURITY_POLICY },
				{ key: "Strict-Transport-Security", value: "max-age=31536000" },
			]
		: []),
];

// The Declare widget host (public/declare/host.html) is framed by the chat page,
// and the sandboxed iframe it boots compiles widgets with `new Function`, so its
// document carries a CSP of its own: framed only by this app, eval allowed only
// inside the sandbox (no allow-same-origin — the widget never reaches this
// origin's storage or DOM).
const WIDGET_HOST_HEADERS = [
	{ key: "X-Frame-Options", value: "SAMEORIGIN" },
	...(production
		? [
				{
					key: "Content-Security-Policy",
					value: CONTENT_SECURITY_POLICY.replace("frame-ancestors 'none'", "frame-ancestors 'self'").replace(
						"script-src 'self' 'unsafe-inline' https://www.youtube.com https://s.ytimg.com",
						"script-src 'self' 'unsafe-inline' 'unsafe-eval'",
					),
				},
			]
		: []),
];

// The sandboxed widget's origin is opaque, so every request it makes back here
// is cross-origin: CORS for the fetch, CORP released for the subresource load.
const WIDGET_ASSET_HEADERS = [
	{ key: "Access-Control-Allow-Origin", value: "*" },
	{ key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
];

const nextConfig: NextConfig = {
	// Old links and bookmarks keep working: the Progress page was /plan.
	async redirects() {
		return [{ source: "/plan", destination: "/progress", permanent: false }];
	},
	async headers() {
		return [
			{ source: "/:path*", headers: SECURITY_HEADERS },
			// After the catch-all: for these paths the later rules' values win.
			{ source: "/declare/host.html", headers: WIDGET_HOST_HEADERS },
			{ source: "/declare/:path*", headers: WIDGET_ASSET_HEADERS },
			{ source: "/api/declare-widget/:path*", headers: WIDGET_ASSET_HEADERS },
		];
	},
	experimental: {
		workerThreads: true,
		cpus: process.env.LANNA_BUILD_WORKERS
			? Number(process.env.LANNA_BUILD_WORKERS)
			: Math.min(8, Math.max(2, os.cpus().length - 1)),
		// Next buffers a request body for the proxy up to this size and silently cuts off the rest.
		proxyClientMaxBodySize: "13mb",
		// A page rendered before the click (components/instant-navigation.tsx) is reused by
		// the router for `static` seconds. Next's default is 300; 30 is the lowest it takes.
		// lib/render-ahead.ts counts on this number.
		staleTimes: { static: 30 },
	},
	// scripts/install-local.mjs runs the type check beside the build and stops on an error.
	typescript: { ignoreBuildErrors: process.env.LANNA_TYPES_CHECKED_SEPARATELY === "1" },
	env: { LANNA_VERSION: pkg.version, LANNA_HOMEPAGE: pkg.homepage },
	// The desktop app starts .next/standalone/server.js. Next leaves public/ and .next/static out of that folder;
	// scripts/build-server.mjs copies them in.
	output: "standalone",
	devIndicators: false,
	// Next refuses to serve development files to an origin that is not listed, such as a phone on the tailnet.
	allowedDevOrigins:
		process.env.NODE_ENV === "development" && process.env.LANNA_TAILNET_HOST
			? [process.env.LANNA_TAILNET_HOST]
			: undefined,
	// The trace would otherwise carry the learner's own data and keys into the packaged app; build-server.mjs refuses
	// to package them as well. Do not exclude whole folders such as dist/ here: Next's tracer then drops the dist/ of
	// the packages in serverExternalPackages too, and the packaged server cannot start.
	outputFileTracingExcludes: {
		"*": [
			"**/data/**/*",
			"auth.json",
			"subscriptions.json*",
			".env*",
			// Next's tracer follows its own optional sharp image optimizer, which the server never runs.
			"node_modules/sharp/**/*",
			"node_modules/@img/**/*",
			"node_modules/pdfjs-dist/**/*.map",
		],
	},
	// What the trace cannot see: JSON imported with an attribute, files opened by a path made at run time, imports
	// through a variable, and optional native packages. scripts/smoke-provider-runtime.mjs fails when one is missing.
	outputFileTracingIncludes: {
		"*": [
			"curriculum/**/*",
			"src/agent/prompts/**/*",
			"scripts/spotify_helper.py",
			".claude/skills/{slovak,russian,eesti}-language/references/*.md",
			"node_modules/pdfjs-dist/package.json",
			"node_modules/pdfjs-dist/legacy/build/pdf.mjs",
			"node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
			"node_modules/pdfjs-dist/legacy/build/pdf.min.mjs",
			"node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs",
			"node_modules/pdfjs-dist/standard_fonts/**/*",
			// npm installs only this platform's binary.
			"node_modules/@napi-rs/canvas-*/**/*",
			"node_modules/@earendil-works/pi-ai/dist/providers/data/**/*",
			"node_modules/@earendil-works/pi-ai/dist/auth/oauth/{load,github-copilot,xai,device-code,openai-chatgpt,pkce}.js",
			"node_modules/@earendil-works/pi-ai/dist/utils/{oauth-page,provider-env}.js",
			"node_modules/@earendil-works/pi-ai/dist/utils/sleep.js",
			"node_modules/@earendil-works/pi-agent-core/dist/**/*.json",
			// **/data/**/* above also hides these three from the tracer, though none of them keeps data there.
			"node_modules/gcp-metadata/**/*",
			"node_modules/json-bigint/**/*",
			"node_modules/bignumber.js/**/*",
		],
	},
	// Bundling breaks pi-ai's run-time imports, pdf.js's worker path and the canvas's native binary.
	serverExternalPackages: ["@earendil-works/pi-ai", "@earendil-works/pi-agent-core", "pdfjs-dist", "@napi-rs/canvas"],
};

export default function configure(phase: string): NextConfig {
	if (phase === PHASE_DEVELOPMENT_SERVER || phase === PHASE_PRODUCTION_SERVER) {
		const data = process.env.LANNA_DATA_DIR
			? path.resolve(process.env.LANNA_DATA_DIR)
			: fileURLToPath(new URL("./data", import.meta.url));
		migrateMediaLibraries(data);
	}
	return nextConfig;
}
