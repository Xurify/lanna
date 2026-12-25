import { isSubscriptionProvider } from "../core/contracts/subscriptions.ts";
import {
	isSaveableKey,
	keyProblem,
	PROVIDER_KEYS,
	SERVICE_KEYS,
	serviceKey,
	type KeyStatus,
} from "../core/key-catalog.ts";
import { processWide } from "../core/process-wide.ts";
import { disabledKeys, keySaveDates, savedKeys } from "../store/auth.ts";
import { subscriptionSignedIn } from "../store/subscription-credentials.ts";
import { youtubeProxySecrets } from "./youtube-proxy.ts";

const SHORTEST_SECRET = 8;

const environment = processWide("keys.environment", () => ({ values: new Map<string, string>(), read: false }));

function knownIds(): Set<string> {
	return new Set([
		...SERVICE_KEYS.map(({ id }) => id),
		...PROVIDER_KEYS.map(({ envVar }) => envVar),
		...Object.keys(savedKeys.all()),
	]);
}

export function keyValue(id: string): string | undefined {
	return disabledKeys.all().has(id) ? undefined : (process.env[id] ?? savedKeys.all()[id]);
}

function storedValue(id: string): string | undefined {
	return environment.values.get(id) ?? savedKeys.all()[id];
}

// pi-ai reads a provider's key from process.env on every request, so a saved key has to live there too.
function putInEnvironment(id: string): void {
	const value = disabledKeys.all().has(id) ? undefined : storedValue(id);
	if (value === undefined) delete process.env[id];
	else process.env[id] = value;
}

export function initAuthEnv(): void {
	const ids = knownIds();
	if (!environment.read && process.env.LANNA_IGNORE_ENV_KEYS !== "1")
		for (const id of ids) {
			const value = process.env[id];
			if (value) environment.values.set(id, value);
		}
	environment.read = true;
	for (const id of ids) putInEnvironment(id);
}

function masked(value: string): string {
	const key = value.trim();
	return `…${key.slice(-4)} (${key.length} chars)`;
}

export function keyStatus(id: string): KeyStatus {
	const info = serviceKey(id) ?? null;
	const value = storedValue(id);
	const saved = savedKeys.all()[id];
	const fromEnvironment = environment.values.get(id);
	const disabled = disabledKeys.all().has(id);
	const source = fromEnvironment !== undefined ? "env" : saved !== undefined ? "file" : "none";
	return {
		id,
		info,
		present: value !== undefined,
		masked: value === undefined ? null : masked(value),
		source,
		shadowedByEnv: source === "env" && !disabled && saved !== undefined && saved !== fromEnvironment,
		disabled: disabled && value !== undefined,
		savedAt: source === "file" ? (keySaveDates.all()[id] ?? null) : null,
		...(info?.notSecret && value !== undefined && { value: value.trim() }),
	};
}

export function keyStatuses(): KeyStatus[] {
	return [...knownIds()].map(keyStatus).filter((status) => status.info !== null || status.present);
}

export function saveKey(id: string, value: string): { ok: true; status: KeyStatus } | { ok: false; error: string } {
	if (!isSaveableKey(id)) return { ok: false, error: `Lanna does not use a key called ${id}` };
	const error = keyProblem(id, value);
	if (error) return { ok: false, error };
	savedKeys.set(id, value.trim());
	keySaveDates.set(id, new Date().toISOString());
	return { ok: true, status: setKeyEnabled(id, true) };
}

export function deleteKey(id: string): KeyStatus {
	savedKeys.delete(id);
	keySaveDates.delete(id);
	return setKeyEnabled(id, true);
}

export function setKeyEnabled(id: string, enabled: boolean): KeyStatus {
	disabledKeys.set(id, !enabled);
	putInEnvironment(id);
	return keyStatus(id);
}

export function providerKeyPresent(provider: string): boolean {
	if (isSubscriptionProvider(provider)) return subscriptionSignedIn(provider);
	const key = PROVIDER_KEYS.find(({ id }) => id === provider);
	return key === undefined || keyValue(key.envVar) !== undefined;
}

export function redactSecrets(text: string): string {
	const secrets = [
		...[...knownIds()].filter((id) => !serviceKey(id)?.notSecret).map((id) => keyValue(id)?.trim() ?? ""),
		process.env.LANNA_PROXY_SECRET?.trim() ?? "",
		...youtubeProxySecrets(),
	].filter((secret) => secret.length >= SHORTEST_SECRET);
	return secrets.reduce((clean, secret) => clean.replaceAll(secret, () => "[key hidden]"), text);
}

initAuthEnv();
