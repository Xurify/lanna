// Tailscale Serve connects from the same computer it runs on.
// Serve's identity headers do not prove access alone: Funnel and tagged-device traffic may arrive without them.
import { createHash, timingSafeEqual } from "node:crypto";
import { loopbackHost } from "./desktop-access.ts";

export const DEVICE_COOKIE = "lanna_device";
export const DEVICE_SESSION_DAYS = 180;
export const PAIRING_CODE_MINUTES = 5;
export const PAIRING_MAX_FAILURES = 5;
export const PAIRING_CODE_DIGITS = 6;

const DEFAULT_PORT = 3010;

const REMOTE_OFF_MESSAGE = "Remote access is off. Turn it on in Settings → Devices, on this computer.";
const ONLY_THIS_COMPUTER_API = "The Lanna API only answers this computer.";
const ONLY_THIS_COMPUTER_PAGE = "Lanna only answers this computer.";
const DESKTOP_ONLY_API = "Desktop API access requires the trusted Lanna window.";
const ADDRESS_NOT_ALLOWED = "This address is not allowed. Use this computer’s Tailscale name.";
const PUBLIC_NOT_CONFIGURED =
	"The public address is not set up: LANNA_PUBLIC_HOST must be a host name, and LANNA_PROXY_SECRET at least 32 characters.";
const ONLY_THROUGH_PROXY = "This address answers only through its reverse proxy.";
const PUBLIC_ADDRESS_MISMATCH = "This address is not allowed. Use the public address.";
const HTTPS_REQUIRED = "This address needs HTTPS.";
const WEB_ACCESS_OFF =
	"Web access is off. Turn it on in Settings → Devices, or run npm run web:password on the server.";
const CROSS_ORIGIN = "This request did not come from Lanna’s own page.";

// Next.js sets all four x-forwarded-* headers on every request, filling in any that are missing.
// Tailscale identity headers come only with tailnet traffic.
const PROXY_HEADERS = [
	"forwarded",
	"x-real-ip",
	"tailscale-user-login",
	"tailscale-user-name",
	"tailscale-user-profile-pic",
	"tailscale-app-capabilities",
];

export const PROXY_SECRET_HEADER = "x-lanna-proxy-secret";
const PROXY_SECRET_MIN_LENGTH = 32;

export type PublicMode = { host: string; secretConfigured: boolean; secretOk: boolean };

export type AccessInput = {
	pathname: string;
	method: string;
	host: string | null;
	headers: Headers;
	enabled: boolean;
	desktopWindow: boolean;
	desktopApiOk: boolean;
	paired: boolean;
	publicMode?: PublicMode | null;
};

type AccessDecision =
	| { action: "allow" }
	| { action: "refuse"; message: string }
	| { action: "pair" }
	| { action: "login" };

function proxied(headers: Headers): boolean {
	return PROXY_HEADERS.some((name) => headers.has(name));
}

// Next's router passes the original Host in x-forwarded-host; the app worker sees the router's own Host.
function addressedBy(input: Pick<AccessInput, "host" | "headers">): (string | null)[] {
	const original = input.headers.get("x-forwarded-host");
	return original ? [input.host, original] : [input.host];
}

export function fromThisComputer(headers: Headers, host: string | null): boolean {
	return !proxied(headers) && addressedBy({ host, headers }).every((name) => loopbackHost(name));
}

export function tailnetHost(host: string | null): boolean {
	if (!host) return false;
	const name = (host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : (host.split(":")[0] ?? "")).toLowerCase();
	return name.endsWith(".ts.net");
}

function staticPath(pathname: string): boolean {
	return (
		pathname.startsWith("/_next/") ||
		pathname.startsWith("/icons/") ||
		pathname === "/favicon.ico" ||
		pathname === "/apple-icon.png" ||
		pathname === "/manifest.webmanifest"
	);
}

export function publicPath(pathname: string, method: string): boolean {
	if (pathname === "/pair") return method === "GET" || method === "HEAD";
	if (pathname === "/api/access/pair") return method === "POST";
	return staticPath(pathname);
}

export function publicWebPath(pathname: string, method: string): boolean {
	if (pathname === "/login") return method === "GET" || method === "HEAD";
	if (pathname === "/api/access/login") return method === "POST";
	return staticPath(pathname);
}

export function validPublicHost(host: string): boolean {
	return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host);
}

// Next 16 does not pass the TCP peer to proxy.ts.
// x-forwarded-* headers are either set by Next or sent by the client, so they prove nothing.
export function publicModeFrom(
	headers: Headers,
	env: Record<string, string | undefined> = process.env,
): PublicMode | null {
	const host = env.LANNA_PUBLIC_HOST?.trim().toLowerCase();
	if (!host) return null;
	const secret = env.LANNA_PROXY_SECRET ?? "";
	const secretConfigured = secret.length >= PROXY_SECRET_MIN_LENGTH;
	const supplied = headers.get(PROXY_SECRET_HEADER);
	return {
		host,
		secretConfigured,
		secretOk: secretConfigured && supplied !== null && sameHash(hashSecret(supplied), hashSecret(secret)),
	};
}

export function originAllowed(origin: string | null, host: string): boolean {
	return origin === `https://${host}`;
}

function changesState(method: string): boolean {
	return method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
}

// nginx sends the upstream's own name (127.0.0.1:3010) as Host unless told otherwise.
function decidePublic(input: AccessInput, mode: PublicMode): AccessDecision {
	if (!validPublicHost(mode.host) || !mode.secretConfigured)
		return { action: "refuse", message: PUBLIC_NOT_CONFIGURED };
	if (!mode.secretOk) return { action: "refuse", message: ONLY_THROUGH_PROXY };
	if (!addressedBy(input).every((name) => name?.toLowerCase() === mode.host))
		return { action: "refuse", message: PUBLIC_ADDRESS_MISMATCH };
	if (input.headers.get("x-forwarded-proto") !== "https") return { action: "refuse", message: HTTPS_REQUIRED };
	if (!input.enabled) return { action: "refuse", message: WEB_ACCESS_OFF };
	if (changesState(input.method) && !originAllowed(input.headers.get("origin"), mode.host))
		return { action: "refuse", message: CROSS_ORIGIN };
	if (publicWebPath(input.pathname, input.method)) return { action: "allow" };
	return input.paired ? { action: "allow" } : { action: "login" };
}

export function safeNext(path: string | null | undefined): string {
	if (!path || !path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\") || /[\u0000-\u001f]/.test(path))
		return "/";
	if (path === "/login" || path.startsWith("/login?") || path.startsWith("/pair")) return "/";
	return path;
}

// nginx's $proxy_add_x_forwarded_for appends the peer to whatever X-Forwarded-For the client sent,
// so only the last entry is the proxy's.
export function clientAddress(headers: Headers): string {
	const last = (headers.get("x-forwarded-for") ?? "").split(",").pop()?.trim() ?? "";
	return last ? last.slice(0, 64) : "unknown";
}

export function decideAccess(input: AccessInput): AccessDecision {
	const api = input.pathname === "/api" || input.pathname.startsWith("/api/");
	const names = addressedBy(input);
	const publicMode = input.publicMode;
	if (publicMode && (publicMode.secretOk || !names.some((name) => tailnetHost(name))))
		return decidePublic(input, publicMode);
	const viaProxy = proxied(input.headers);
	if (fromThisComputer(input.headers, input.host)) {
		if (api && !input.desktopApiOk) return { action: "refuse", message: DESKTOP_ONLY_API };
		return { action: "allow" };
	}
	if (!input.enabled) {
		if (viaProxy) return { action: "refuse", message: REMOTE_OFF_MESSAGE };
		return { action: "refuse", message: api ? ONLY_THIS_COMPUTER_API : ONLY_THIS_COMPUTER_PAGE };
	}
	if (!names.every((name) => loopbackHost(name) || tailnetHost(name)))
		return { action: "refuse", message: ADDRESS_NOT_ALLOWED };
	if (input.desktopWindow) return { action: "allow" };
	if (publicPath(input.pathname, input.method)) return { action: "allow" };
	if (input.paired) return { action: "allow" };
	return { action: "pair" };
}

export function readCookie(headers: Headers, name: string): string | null {
	const raw = headers.get("cookie");
	if (!raw) return null;
	for (const part of raw.split(";")) {
		const eq = part.indexOf("=");
		if (eq < 0) continue;
		if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim() || null;
	}
	return null;
}

const URL_BASE = "http://127.0.0.1";

export function secureRequest(url: string, headers: Headers): boolean {
	return new URL(url, URL_BASE).protocol === "https:" || headers.get("x-forwarded-proto") === "https";
}

export function deviceCookie(token: string, secure: boolean): string {
	const attributes = ["Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${DEVICE_SESSION_DAYS * 86_400}`];
	if (secure) attributes.push("Secure");
	return [`${DEVICE_COOKIE}=${token}`, ...attributes].join("; ");
}

export function clearDeviceCookie(secure: boolean): string {
	const attributes = ["Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
	if (secure) attributes.push("Secure");
	return [`${DEVICE_COOKIE}=`, ...attributes].join("; ");
}

export function hashSecret(value: string): string {
	return createHash("sha256").update(value).digest("hex");
}

export function sameHash(a: string, b: string): boolean {
	const x = Buffer.from(a);
	const y = Buffer.from(b);
	return x.length === y.length && timingSafeEqual(x, y);
}

export function normalizeCode(input: unknown): string | null {
	if (typeof input !== "string") return null;
	const digits = input.replace(/[\s-]/g, "");
	return new RegExp(`^\\d{${PAIRING_CODE_DIGITS}}$`).test(digits) ? digits : null;
}

export function formatCode(code: string): string {
	const half = Math.floor(code.length / 2);
	return `${code.slice(0, half)} ${code.slice(half)}`;
}

export function deviceNameFromAgent(agent: string | null): string {
	const ua = agent ?? "";
	if (/iPad/.test(ua)) return "iPad";
	if (/iPhone/.test(ua)) return "iPhone";
	if (/Android/.test(ua)) return "Android device";
	if (/Macintosh/.test(ua)) return "Mac or iPad";
	if (/Windows/.test(ua)) return "Windows PC";
	if (/Linux/.test(ua)) return "Linux computer";
	return "Browser";
}

export function cleanDeviceName(input: unknown, fallback: string): string {
	if (typeof input !== "string") return fallback;
	const name = input
		.replace(/[\u0000-\u001f\u007f]/g, "")
		.trim()
		.slice(0, 40);
	return name || fallback;
}

export function listeningPort(url: string, env: Record<string, string | undefined> = process.env): number {
	return Number(new URL(url, URL_BASE).port) || Number(env.PORT) || DEFAULT_PORT;
}
