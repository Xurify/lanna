import { timingSafeEqual } from "node:crypto";

export function desktopAPIAuthorized(headers: Headers, env: Record<string, string | undefined> = process.env): boolean {
	if (env.LANNA_DESKTOP_SERVER !== "1" && !env.LANNA_DESKTOP_API_SECRET) return true;
	return desktopWindowRequest(headers, env);
}

export function desktopWindowRequest(headers: Headers, env: Record<string, string | undefined> = process.env): boolean {
	const expected = env.LANNA_DESKTOP_API_SECRET;
	if (!expected || expected.length < 64) return false;
	const supplied = headers.get("x-lanna-desktop");
	if (!supplied) return false;
	const actual = Buffer.from(supplied);
	const wanted = Buffer.from(expected);
	return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}

export function loopbackHost(host: string | null): boolean {
	if (!host) return true;
	const name = host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0];
	return name === "localhost" || name === "127.0.0.1" || name === "[::1]";
}
