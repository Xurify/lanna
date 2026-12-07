/** A failed model call said so a learner can act on it: which provider and model, what went wrong, and where to fix it. */

import { AUTH_PROVIDER_KEYS } from "../core/auth-keys.ts";
import { lookupModelName } from "../agent/subscription-credentials-registry.ts";
import { briefError } from "./tasks.ts";

// Provider SDKs (Anthropic, OpenAI) put the HTTP status and the raw body in Error.message: `401 {"error":{...}}`.
const STATUS_LINE = /^(\d{3})\s+(.*)$/s;
const OUT_OF_CREDIT = /usage limits?|credit balance|quota|billing|insufficient.?funds/i;
const UNREACHABLE = /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|fetch failed|Connection error|network/i;
const DETAIL_CHARS = 90;
const MESSAGE_CHARS = 320;

interface ProviderFailure {
	status: number;
	type?: string;
	message?: string;
}

function parseFailure(line: string): ProviderFailure | null {
	const match = STATUS_LINE.exec(line.trim());
	if (!match) return null;
	const status = Number(match[1]);
	if (status < 400 || status > 599) return null;
	let body: unknown;
	try {
		body = JSON.parse(match[2]!);
	} catch {
		return { status, message: match[2]!.trim() || undefined };
	}
	const record = body as { error?: { message?: unknown; type?: unknown; code?: unknown } | string; message?: unknown };
	const inner =
		typeof record.error === "object" && record.error
			? record.error
			: { message: typeof record.error === "string" ? record.error : record.message };
	const type = typeof inner.type === "string" ? inner.type : typeof inner.code === "string" ? inner.code : undefined;
	return {
		status,
		...(type ? { type } : {}),
		...(typeof inner.message === "string" && inner.message.trim() ? { message: inner.message.trim() } : {}),
	};
}

function catalogName(provider: string, id: string): string | undefined {
	try {
		return lookupModelName(provider, id);
	} catch {
		return undefined;
	}
}

function providerLabel(provider: string): string {
	const known = AUTH_PROVIDER_KEYS.find((p) => p.id === provider);
	if (known) return known.label;
	const base = AUTH_PROVIDER_KEYS.find((p) => provider.startsWith(`${p.id}-`));
	return base?.label ?? provider;
}

function clip(text: string, max: number): string {
	return text.length > max ? `${text.slice(0, max - 3).trimEnd()}...` : text;
}

/** One message for a failed model call. `model` is the slot's "provider:id". */
export function describeModelError(
	err: unknown,
	model?: string | null,
	nameOf: (provider: string, id: string) => string | undefined = catalogName,
): string {
	const raw = err instanceof Error ? err.message : String(err);
	const lastLine =
		raw
			.split(/\r\n|\r|\n/)
			.map((l) => l.trim())
			.filter(Boolean)
			.pop() ?? "";
	const colon = model ? model.indexOf(":") : -1;
	if (!model || colon < 1 || /No model is configured/.test(raw)) return briefError(raw);
	const providerId = model.slice(0, colon);
	const id = model.slice(colon + 1);
	const provider = providerLabel(providerId);
	const name = nameOf(providerId, id) ?? id;
	const failure = parseFailure(lastLine);
	if (!failure) {
		if (UNREACHABLE.test(raw))
			return `Could not reach ${provider} to run ${name}. Check the internet connection and try again.`;
		return clip(`${name} (${provider}) failed: ${briefError(raw)}`, MESSAGE_CHARS);
	}
	const { status, type, message } = failure;
	const detail = `(${[status, type].filter(Boolean).join(" ")}${message ? `: ${clip(message.replace(/\.$/, ""), DETAIL_CHARS)}` : ""})`;
	const settings = "Settings → AI models";
	let what: string;
	if (message && OUT_OF_CREDIT.test(message))
		what = `The ${provider} API key is out of credit, so ${name} could not run. Add credit with ${provider}, or pick another model in ${settings}.`;
	else if (status === 401 || type === "authentication_error")
		what = `${provider} did not accept the API key, so ${name} could not run. Enter a working ${provider} key in Settings → API keys.`;
	else if (status === 403 || type === "permission_error")
		what = `${provider} refused ${name} for this API key. Check the key's access with ${provider}, or pick another model in ${settings}.`;
	else if (status === 404 || type === "not_found_error")
		what = `${provider} does not offer ${name} to this key. Pick another model in ${settings}.`;
	else if (status === 429 || type === "rate_limit_error")
		what = `${provider} is limiting requests to ${name} right now. Try again in a minute.`;
	else if (status >= 500)
		what = `${provider} had a problem on its side running ${name}. Try again in a few minutes, or pick another model in ${settings}.`;
	else what = `${provider} turned down the request to ${name}.`;
	return clip(`${what} ${detail}`, MESSAGE_CHARS);
}

/** A `.catch` for a model call: rethrows the failure described, a stop as it is. */
export function rethrowModelError(model: string | null | undefined): (err: unknown) => never {
	return (err) => {
		if (err instanceof Error && err.name === "AbortError") throw err;
		throw new Error(describeModelError(err, model));
	};
}

/** The HTTP status for a failed model-backed request: 503 when no model is
 *  set, 404 or 400 when the message matches, else 502 (the provider failed). */
export function modelErrorStatus(message: string, problems: { notFound?: RegExp; badRequest?: RegExp } = {}): number {
	if (/No model is configured/.test(message)) return 503;
	if (problems.notFound?.test(message)) return 404;
	if (problems.badRequest?.test(message)) return 400;
	return 502;
}
