/**
 * The one wrapper every app/api route handler goes through. It bounds the
 * request body by counting bytes, turns a thrown error into a JSON answer that
 * names no key, path or stack, and gives every answer a Cache-Control header.
 */
import type { Static, TSchema } from "typebox";
import { Value } from "typebox/value";
import { BODY_LIMITS, readBoundedBody, tooLargeResponse } from "./body-limit.ts";
import { redactSecrets } from "./keys.ts";
// Next bundles every route on its own, so each module whose import registers
// something process-wide (the keys reflected into env, the per-request language,
// the subscription sign-ins) is imported here, where every route loads it.
import "./request-language.ts";
import "./subscriptions.ts";

export const NO_STORE = "no-store";
export const IMMUTABLE = "private, max-age=31536000, immutable";
export const SERVER_ERROR = "Something went wrong on the server. Try again.";

/** UTC+14 (Line Islands), the furthest a time-zone offset reaches, in minutes. */
const UTC_PLUS_14_MINUTES = 840;
const PUBLIC_MESSAGE_CHARS = 300;
const BODILESS_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const ABSOLUTE_PATH = /(?:\b[A-Za-z]:[\\/]|\/(?:Users|home|root|tmp|var|private|opt|mnt|Volumes|srv|etc)\/)[^\s"'`)]*/g;
const KEY_SHAPED =
	/\b(?:sk|pk|rk|gsk|xai|key)[-_][A-Za-z0-9_-]{16,}|\bAIza[A-Za-z0-9_-]{30,}|\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;

/** A refusal a handler throws on purpose: its message is written for the learner and is sent as it is. */
export class ApiError extends Error {
	constructor(
		readonly status: number,
		message: string,
		readonly fields: Record<string, unknown> = {},
	) {
		super(message);
	}
}

type Handler = (...args: any[]) => Response | Promise<Response>;
type RouteHandler<H extends Handler> = (...args: Parameters<H>) => Promise<Response>;
export type ApiRouteOptions = {
	/** The most the body may hold; BODY_LIMITS.json when left out. */
	maxBytes?: number;
	/** The Cache-Control an answer gets when the handler set none; no-store when left out. */
	cacheControl?: string;
};

const boundedRequests = new WeakSet<Request>();

export function apiRoute<H extends Handler>(handler: H): RouteHandler<H>;
export function apiRoute<H extends Handler>(options: ApiRouteOptions, handler: H): RouteHandler<H>;
export function apiRoute<H extends Handler>(optionsOrHandler: ApiRouteOptions | H, maybeHandler?: H): RouteHandler<H> {
	const options = typeof optionsOrHandler === "function" ? {} : optionsOrHandler;
	const handler = typeof optionsOrHandler === "function" ? optionsOrHandler : maybeHandler!;
	const maxBytes = options.maxBytes ?? BODY_LIMITS.json;
	const cacheControl = options.cacheControl ?? NO_STORE;
	return async (...args) => {
		const [request, ...rest] = args as unknown[];
		let response: Response;
		try {
			const bounded = request instanceof Request ? await boundRequest(request, maxBytes) : request;
			response = bounded instanceof Response ? bounded : await handler(bounded, ...rest);
		} catch (err) {
			if (isNextControlFlow(err)) throw err;
			response = errorResponse(err, request instanceof Request ? request : undefined);
		}
		return withCacheControl(response, cacheControl);
	};
}

/** The request with its body read into memory, or a 413 once the body passes `maxBytes`. */
async function boundRequest(request: Request, maxBytes: number): Promise<Request | Response> {
	if (BODILESS_METHODS.has(request.method) || !request.body || boundedRequests.has(request)) return request;
	const bytes = await readBoundedBody(request, maxBytes);
	if (bytes === "too-large") return tooLargeResponse(maxBytes);
	const headers = new Headers(request.headers);
	headers.delete("transfer-encoding");
	headers.set("content-length", String(bytes.byteLength));
	const bounded = new Request(request.url, {
		method: request.method,
		headers,
		body: bytes.byteLength > 0 ? (bytes as Uint8Array<ArrayBuffer>) : null,
		signal: request.signal,
	});
	boundedRequests.add(bounded);
	return bounded;
}

/** Next signals redirects, not-found and dynamic rendering by throwing errors that carry a string digest. */
function isNextControlFlow(err: unknown): boolean {
	return typeof err === "object" && err !== null && typeof (err as { digest?: unknown }).digest === "string";
}

function errorResponse(err: unknown, request: Request | undefined): Response {
	if (err instanceof ApiError) {
		return Response.json({ error: err.message, message: err.message, ...err.fields }, { status: err.status });
	}
	const where = request ? `${request.method} ${new URL(request.url).pathname}` : "handler";
	const detail = err instanceof Error ? (err.stack ?? err.message) : String(err);
	console.error(`[api] ${where} failed: ${scrub(detail)}`);
	return Response.json({ error: SERVER_ERROR, message: SERVER_ERROR }, { status: 500 });
}

function withCacheControl(response: Response, value: string): Response {
	if (response.headers.has("cache-control")) return response;
	try {
		response.headers.set("cache-control", value);
		return response;
	} catch {
		const copy = new Response(response.body, response);
		copy.headers.set("cache-control", value);
		return copy;
	}
}

function scrub(text: string): string {
	return redactSecrets(text).replace(KEY_SHAPED, "[key hidden]").replace(ABSOLUTE_PATH, "[path]");
}

/** What an error may say to the learner: its first line, with keys, tokens and file paths taken out. */
export function publicErrorMessage(err: unknown, fallback: string = SERVER_ERROR): string {
	const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
	const firstLine = scrub(raw.split(/\r?\n/, 1)[0] ?? "").trim();
	if (!firstLine) return fallback;
	return firstLine.length > PUBLIC_MESSAGE_CHARS ? `${firstLine.slice(0, PUBLIC_MESSAGE_CHARS - 1)}…` : firstLine;
}

/** application/json, any +json type, or the text/plain a browser gives a string body with no type set. */
function sendsJson(contentType: string | null): boolean {
	if (contentType === null) return true;
	const media = (contentType.split(";", 1)[0] ?? "").trim().toLowerCase();
	return media === "" || media === "application/json" || media.endsWith("+json") || media === "text/plain";
}

async function boundedText(request: Request): Promise<string> {
	if (boundedRequests.has(request)) return request.text();
	const bytes = await readBoundedBody(request, BODY_LIMITS.json);
	if (bytes === "too-large") {
		const refusal = (await tooLargeResponse(BODY_LIMITS.json).json()) as Record<string, unknown>;
		throw new ApiError(413, String(refusal.message), refusal);
	}
	return new TextDecoder().decode(bytes);
}

/**
 * The parsed JSON body, or `fallback` when the body is empty or not JSON.
 * A body sent as a form or a file is a 415.
 */
export async function readJsonBody(request: Request, fallback: unknown = null): Promise<unknown> {
	if (!sendsJson(request.headers.get("content-type"))) {
		throw new ApiError(415, "Send the body as JSON (Content-Type: application/json).");
	}
	const text = await boundedText(request);
	if (!text.trim()) return fallback;
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return fallback;
	}
}

/** The JSON body checked against `schema`; a 400 with `invalid` as its message when it is missing, malformed or another shape. */
export async function readJson<S extends TSchema>(request: Request, schema: S, invalid: string): Promise<Static<S>> {
	const body = await readJsonBody(request, undefined);
	if (body === undefined || !Value.Check(schema, body)) throw new ApiError(400, invalid);
	return body as Static<S>;
}

/** A time-zone offset in minutes as Date#getTimezoneOffset gives it, or undefined when it is not a number in range. */
export function tzOffset(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= UTC_PLUS_14_MINUTES
		? value
		: undefined;
}

/** The `tz` query parameter; a missing one reads as 0, because Number(null) is 0. */
export function tzOf(request: Request): number | undefined {
	return tzOffset(Number(new URL(request.url).searchParams.get("tz")));
}
