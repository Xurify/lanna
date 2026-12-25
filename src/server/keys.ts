import {
	AUTH_KEYS,
	AUTH_PROVIDER_KEYS,
	AUTH_PROVIDER_ENV_VARS,
	type AuthKeyStatus,
	genericProviderKeyGuard,
	isKnownAuthKey,
	isPlainAuthSetting,
	isProviderEnvVar,
	maskKey,
	validateKeyShape,
} from "../core/auth-keys.ts";
import { authKeyDisabled, authKeySavedAt, authStore } from "../store/auth.ts";
import { isSubscriptionProvider } from "../core/contracts/subscriptions.ts";
import { subscriptionSignedIn } from "../store/subscription-credentials.ts";
import { youtubeProxySecrets } from "./youtube-proxy.ts";

// Next dev hot reload re-imports modules, so state that must survive it is kept on globalThis.
interface AuthBoot {
	realEnv: Set<string>;
	fillGap: Set<string>;
	realValues: Record<string, string>;
}
const BOOT_KEY = Symbol.for("lanna.authBoot");

function boot(): AuthBoot {
	const g = globalThis as Record<symbol, AuthBoot | undefined>;
	if (!g[BOOT_KEY]) g[BOOT_KEY] = { realEnv: new Set(), fillGap: new Set(), realValues: {} };
	return g[BOOT_KEY];
}

export function isWritableAuthKey(id: string): boolean {
	return isKnownAuthKey(id) || isProviderEnvVar(id);
}

export function providerKeyList() {
	return [...AUTH_PROVIDER_KEYS].sort((a, b) => a.id.localeCompare(b.id));
}

export function envKeysIgnored(): boolean {
	return process.env.LANNA_IGNORE_ENV_KEYS === "1";
}

export function initAuthEnv(): void {
	const record = boot();
	const fileVars = authStore.authVars();
	const managed = new Set<string>([
		...Object.keys(fileVars),
		...AUTH_KEYS.map((k) => k.id),
		...AUTH_PROVIDER_KEYS.map((p) => p.envVar),
	]);
	if (envKeysIgnored()) {
		for (const name of managed) {
			delete process.env[name];
		}
	} else if (record.realEnv.size === 0 && record.fillGap.size === 0) {
		for (const name of managed) {
			const value = process.env[name];
			if (value === undefined) continue;
			record.realEnv.add(name);
			record.realValues[name] = value;
		}
	}
	const disabled = authKeyDisabled.all();
	for (const [name, value] of Object.entries(fileVars)) {
		if (!isManagedName(name) || disabled.has(name)) continue;
		if (process.env[name] === undefined) {
			process.env[name] = value;
			record.fillGap.add(name);
		}
	}
	for (const name of disabled) {
		delete process.env[name];
		record.fillGap.delete(name);
	}
}

function isManagedName(name: string): boolean {
	return isWritableAuthKey(name) || name in authStore.authVars();
}

export function resolveKeyStatuses(
	fileVars: Record<string, string>,
	env: Record<string, string | undefined>,
	realEnv: ReadonlySet<string>,
	providerEnvVars: ReadonlySet<string> = new Set(),
	savedAt: Readonly<Record<string, string>> = {},
	disabled: ReadonlySet<string> = new Set(),
	realValues: Readonly<Record<string, string>> = {},
): AuthKeyStatus[] {
	const ids = new Set<string>([...AUTH_KEYS.map((k) => k.id), ...Object.keys(fileVars)]);
	for (const envVar of providerEnvVars) {
		const held = env[envVar] !== undefined || fileVars[envVar] !== undefined;
		if (held || (disabled.has(envVar) && realValues[envVar] !== undefined)) ids.add(envVar);
	}
	const rows: AuthKeyStatus[] = [];
	for (const id of ids) {
		const envValue = env[id];
		const fileValue = fileVars[id];
		const isRealEnv = realEnv.has(id);
		const isDisabled = disabled.has(id);
		const live =
			envValue !== undefined ? envValue : isDisabled && isRealEnv ? (realValues[id] ?? fileValue) : fileValue;
		const source = isRealEnv ? "env" : live !== undefined ? "file" : "none";
		rows.push({
			id,
			info: AUTH_KEYS.find((k) => k.id === id) ?? null,
			present: live !== undefined,
			masked: live !== undefined ? `${maskKey(live)} (${live.trim().length} chars)` : null,
			source,
			shadowedByEnv: isRealEnv && !isDisabled && fileValue !== undefined && envValue !== fileValue,
			disabled: isDisabled && live !== undefined,
			savedAt: source === "file" ? (savedAt[id] ?? null) : null,
			...(isPlainAuthSetting(id) && live !== undefined ? { value: live.trim() } : {}),
		});
	}
	return rows;
}

export function keyStatuses(): AuthKeyStatus[] {
	return resolveKeyStatuses(
		authStore.authVars(),
		process.env,
		boot().realEnv,
		AUTH_PROVIDER_ENV_VARS,
		authKeySavedAt.all(),
		authKeyDisabled.all(),
		boot().realValues,
	);
}

export function keyValue(id: string): string | undefined {
	if (authKeyDisabled.has(id)) return undefined;
	if (envKeysIgnored()) return authStore.authVars()[id];
	return process.env[id] ?? authStore.authVars()[id];
}

const MIN_SECRET_LENGTH = 8;

export function redactSecrets(text: string): string {
	const ids = new Set<string>([
		...AUTH_KEYS.map((key) => key.id),
		...AUTH_PROVIDER_ENV_VARS,
		...Object.keys(authStore.authVars()),
	]);
	let out = text;
	for (const id of ids) {
		const value = keyValue(id)?.trim();
		if (value && value.length >= MIN_SECRET_LENGTH && !isPlainAuthSetting(id))
			out = out.split(value).join("[key hidden]");
	}
	const proxySecret = process.env.LANNA_PROXY_SECRET?.trim();
	if (proxySecret && proxySecret.length >= MIN_SECRET_LENGTH) {
		out = out.split(proxySecret).join("[key hidden]");
	}
	for (const secret of youtubeProxySecrets()) {
		if (secret.length >= MIN_SECRET_LENGTH) {
			out = out.split(secret).join("[key hidden]");
		}
	}
	return out;
}

export function providerKeyPresent(provider: string): boolean {
	if (isSubscriptionProvider(provider)) return subscriptionSignedIn(provider);
	const info = AUTH_PROVIDER_KEYS.find((p) => p.id === provider);
	return info ? keyValue(info.envVar) !== undefined : true;
}

export function saveKey(id: string, value: string): { ok: true; status: AuthKeyStatus } | { ok: false; error: string } {
	const shape = isProviderEnvVar(id) ? genericProviderKeyGuard(id, value) : validateKeyShape(id, value);
	if (!shape.ok) return { ok: false, error: shape.error };
	const trimmed = value.trim();
	if (authKeyDisabled.has(id)) setKeyEnabled(id, true);
	authStore.setAuthVar(id, trimmed);
	authKeySavedAt.set(id, new Date().toISOString());
	const record = boot();
	if (!record.realEnv.has(id)) {
		process.env[id] = trimmed;
		record.fillGap.add(id);
	}
	return { ok: true, status: keyStatuses().find((s) => s.id === id)! };
}

export function deleteKey(id: string): AuthKeyStatus {
	if (authKeyDisabled.has(id)) setKeyEnabled(id, true);
	authStore.deleteAuthVar(id);
	authKeySavedAt.delete(id);
	const record = boot();
	if (record.fillGap.has(id) && !record.realEnv.has(id)) {
		delete process.env[id];
		record.fillGap.delete(id);
	}
	return keyStatuses().find((s) => s.id === id)!;
}

export function setKeyEnabled(id: string, enabled: boolean): AuthKeyStatus | undefined {
	const record = boot();
	authKeyDisabled.set(id, !enabled);
	if (!enabled) {
		delete process.env[id];
		record.fillGap.delete(id);
	} else if (record.realEnv.has(id) && record.realValues[id] !== undefined && !envKeysIgnored()) {
		process.env[id] = record.realValues[id];
	} else {
		const fileValue = authStore.authVars()[id];
		if (fileValue !== undefined) {
			process.env[id] = fileValue;
			record.fillGap.add(id);
		}
	}
	return keyStatuses().find((s) => s.id === id);
}

initAuthEnv();
