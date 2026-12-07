/**
 * The remote-access file (E21): <data root>/access.json. It holds the switch,
 * at most one pairing code (salted digest, 5 minutes, 5 wrong tries) and the
 * paired devices (digests of their session tokens, 180 days, revocable).
 *
 * Every change runs one at a time and is written to a temporary file and then
 * renamed, so two requests cannot both spend the same wrong try. A file that
 * cannot be read means ON with no devices: phones are refused until
 * `npm run remote:off` writes the file back to off.
 */
import { randomBytes, randomInt } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import { emit } from "../core/events.ts";
import {
	DEVICE_COOKIE,
	DEVICE_SESSION_DAYS,
	PAIRING_CODE_DIGITS,
	PAIRING_CODE_MINUTES,
	PAIRING_MAX_FAILURES,
	hashSecret,
	readCookie,
	sameHash,
} from "./remote-access.ts";

type DeviceRecord = {
	id: string;
	name: string;
	createdAt: string;
	lastSeenAt: string;
	expiresAt: string;
	tokenHash: string;
	via?: "password";
};

type PairingRecord = { salt: string; codeHash: string; expiresAt: string; failures: number };

type AccessFile = {
	version: 1;
	enabled: boolean;
	enabledAt: string | null;
	pairing: PairingRecord | null;
	devices: DeviceRecord[];
};

type AccessStatus = {
	enabled: boolean;
	port: number;
	serveCommand: string;
	devices: {
		id: string;
		name: string;
		createdAt: string;
		lastSeenAt: string;
		current: boolean;
		via: "pairing" | "password";
	}[];
	pairing: { expiresAt: string } | null;
};

type RedeemResult =
	| { ok: true; token: string; device: DeviceRecord }
	| { ok: false; reason: "off" | "no-code" | "expired" }
	| { ok: false; reason: "wrong"; attemptsLeft: number };

/** The shared data root (next to settings.json), never the repo: a repo-side file would be committed by accident. */
const FILE = path.join(PATHS.base, "access.json");
/** A device's last-seen time moves at most this often: one write per quarter hour, not per request. */
const LAST_SEEN_EVERY_MS = 15 * 60_000;
const DAY_MS = 86_400_000;

function emptyAccess(): AccessFile {
	return { version: 1, enabled: false, enabledAt: null, pairing: null, devices: [] };
}

function unreadableAccess(): AccessFile {
	return { ...emptyAccess(), enabled: true };
}

function isDevice(value: unknown): value is DeviceRecord {
	const d = value as Partial<DeviceRecord> | null;
	return Boolean(
		d &&
		typeof d.id === "string" &&
		typeof d.tokenHash === "string" &&
		typeof d.expiresAt === "string" &&
		(d.via === undefined || d.via === "password"),
	);
}

function isPairing(value: unknown): value is PairingRecord {
	const p = value as Partial<PairingRecord> | null;
	return Boolean(p && typeof p.salt === "string" && typeof p.codeHash === "string" && typeof p.expiresAt === "string");
}

function parseAccess(text: string): AccessFile {
	try {
		const parsed = JSON.parse(text) as Partial<AccessFile>;
		if (typeof parsed?.enabled !== "boolean" || !Array.isArray(parsed.devices)) return unreadableAccess();
		return {
			version: 1,
			enabled: parsed.enabled,
			enabledAt: typeof parsed.enabledAt === "string" ? parsed.enabledAt : null,
			pairing: isPairing(parsed.pairing) ? parsed.pairing : null,
			devices: parsed.devices.filter(isDevice),
		};
	} catch {
		return unreadableAccess();
	}
}

function frozen(access: AccessFile): AccessFile {
	access.devices.forEach((d) => Object.freeze(d));
	Object.freeze(access.devices);
	if (access.pairing) Object.freeze(access.pairing);
	return Object.freeze(access);
}

/**
 * The parsed file and the stat it was read at. The proxy reads the file on every
 * request, so a file that has not changed is not read again. Every write renames a
 * new file into place, so its inode changes even within one millisecond.
 */
let cached: { stamp: string; access: AccessFile } | null = null;

/** The file as it stands: missing means off, unreadable means on with no devices (fail closed). */
export function readAccess(): AccessFile {
	let stamp: string;
	let text: string;
	try {
		const stat = fs.statSync(FILE);
		stamp = `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
		if (cached?.stamp === stamp) return cached.access;
		text = fs.readFileSync(FILE, "utf8");
	} catch (err) {
		cached = null;
		return (err as NodeJS.ErrnoException).code === "ENOENT" ? emptyAccess() : unreadableAccess();
	}
	const access = frozen(parseAccess(text));
	cached = { stamp, access };
	return access;
}

async function writeAccess(next: AccessFile): Promise<void> {
	await fs.promises.mkdir(PATHS.base, { recursive: true });
	const tmp = `${FILE}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
	await fs.promises.writeFile(tmp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
	await fs.promises.rename(tmp, FILE);
	cached = null;
	emit("access-changed", {});
}

let turn: Promise<unknown> = Promise.resolve();
function exclusive<T>(work: () => T | Promise<T>): Promise<T> {
	const run = turn.then(() => work());
	turn = run.then(
		() => undefined,
		() => undefined,
	);
	return run;
}

function newToken(): string {
	return randomBytes(32).toString("base64url");
}

function newDevice(name: string, token: string, at: Date): DeviceRecord {
	const now = at.toISOString();
	return {
		id: `dev_${randomBytes(6).toString("hex")}`,
		name,
		createdAt: now,
		lastSeenAt: now,
		expiresAt: new Date(at.getTime() + DEVICE_SESSION_DAYS * DAY_MS).toISOString(),
		tokenHash: hashSecret(token),
	};
}

/** The live device a token belongs to, or null. Reads only. */
function findLiveDevice(access: AccessFile, token: string, at: Date): DeviceRecord | null {
	const tokenHash = hashSecret(token);
	const device = access.devices.find((d) => sameHash(d.tokenHash, tokenHash));
	if (!device || Date.parse(device.expiresAt) <= at.getTime()) return null;
	return device;
}

export function enableRemoteAccess(options: {
	issueThisComputer: boolean;
	at?: Date;
}): Promise<{ token: string | null; access: AccessFile }> {
	return exclusive(async () => {
		const at = options.at ?? new Date();
		const current = readAccess();
		let next: AccessFile = current.enabled
			? current
			: { ...current, enabled: true, enabledAt: at.toISOString(), pairing: null };
		let token: string | null = null;
		if (options.issueThisComputer) {
			token = newToken();
			next = { ...next, devices: [...next.devices, newDevice("This computer", token, at)] };
		}
		if (next !== current) await writeAccess(next);
		return { token, access: next };
	});
}

export function disableRemoteAccess(): Promise<AccessFile> {
	return exclusive(async () => {
		const next = emptyAccess();
		await writeAccess(next);
		return next;
	});
}

export function createPairingCode(at: Date = new Date()): Promise<{ code: string; expiresAt: string } | "off"> {
	return exclusive(async () => {
		const access = readAccess();
		if (!access.enabled) return "off";
		const code = String(randomInt(0, 10 ** PAIRING_CODE_DIGITS)).padStart(PAIRING_CODE_DIGITS, "0");
		const salt = randomBytes(16).toString("hex");
		const expiresAt = new Date(at.getTime() + PAIRING_CODE_MINUTES * 60_000).toISOString();
		await writeAccess({
			...access,
			pairing: { salt, codeHash: hashSecret(`${salt}:${code}`), expiresAt, failures: 0 },
		});
		return { code, expiresAt };
	});
}

export function redeemPairingCode(input: { code: string; name: string; at?: Date }): Promise<RedeemResult> {
	return exclusive(async (): Promise<RedeemResult> => {
		const at = input.at ?? new Date();
		const access = readAccess();
		if (!access.enabled) return { ok: false, reason: "off" };
		const pairing = access.pairing;
		if (!pairing) return { ok: false, reason: "no-code" };
		if (Date.parse(pairing.expiresAt) <= at.getTime()) {
			await writeAccess({ ...access, pairing: null });
			return { ok: false, reason: "expired" };
		}
		if (!sameHash(hashSecret(`${pairing.salt}:${input.code}`), pairing.codeHash)) {
			const failures = pairing.failures + 1;
			const attemptsLeft = Math.max(0, PAIRING_MAX_FAILURES - failures);
			await writeAccess({ ...access, pairing: attemptsLeft > 0 ? { ...pairing, failures } : null });
			return { ok: false, reason: "wrong", attemptsLeft };
		}
		const token = newToken();
		const device = newDevice(input.name, token, at);
		await writeAccess({ ...access, pairing: null, devices: [...access.devices, device] });
		return { ok: true, token, device };
	});
}

export function resolveDevice(token: string, at: Date = new Date()): Promise<DeviceRecord | null> {
	return exclusive(async () => {
		const access = readAccess();
		if (!access.enabled) return null;
		const device = findLiveDevice(access, token, at);
		const tokenHash = hashSecret(token);
		const expired = access.devices.find((entry) => sameHash(entry.tokenHash, tokenHash));
		if (!device) {
			if (expired) await writeAccess({ ...access, devices: access.devices.filter((entry) => entry !== expired) });
			return null;
		}
		if (at.getTime() - Date.parse(device.lastSeenAt) < LAST_SEEN_EVERY_MS) return device;
		const seen = { ...device, lastSeenAt: at.toISOString() };
		await writeAccess({ ...access, devices: access.devices.map((entry) => (entry.id === device.id ? seen : entry)) });
		return seen;
	});
}

export function issueSession(
	name: string,
	at: Date = new Date(),
): Promise<{ token: string; device: DeviceRecord } | null> {
	return exclusive(async () => {
		const access = readAccess();
		if (!access.enabled) return null;
		const token = newToken();
		const device: DeviceRecord = { ...newDevice(name, token, at), via: "password" };
		await writeAccess({ ...access, devices: [...access.devices, device] });
		return { token, device };
	});
}

export function signEveryoneOut(): Promise<void> {
	return exclusive(async () => {
		const access = readAccess();
		if (access.devices.length > 0 || access.pairing) await writeAccess({ ...access, devices: [], pairing: null });
	});
}

export function revokeToken(token: string): Promise<boolean> {
	return exclusive(async () => {
		const access = readAccess();
		const tokenHash = hashSecret(token);
		const devices = access.devices.filter((entry) => !sameHash(entry.tokenHash, tokenHash));
		if (devices.length === access.devices.length) return false;
		await writeAccess({ ...access, devices });
		return true;
	});
}

export function revokeDevice(id: string): Promise<boolean> {
	return exclusive(async () => {
		const access = readAccess();
		const devices = access.devices.filter((entry) => entry.id !== id);
		if (devices.length === access.devices.length) return false;
		await writeAccess({ ...access, devices });
		return true;
	});
}

/** The Settings → Devices view. Reads only. `current` marks the device that asked. */
export function accessStatus(headers: Headers, port: number, at: Date = new Date()): AccessStatus {
	const access = readAccess();
	const token = readCookie(headers, DEVICE_COOKIE);
	const me = token ? findLiveDevice(access, token, at) : null;
	const live = access.devices.filter((d) => Date.parse(d.expiresAt) > at.getTime());
	return {
		enabled: access.enabled,
		port,
		serveCommand: `tailscale serve --bg ${port}`,
		devices: live.map((d) => ({
			id: d.id,
			name: d.name,
			createdAt: d.createdAt,
			lastSeenAt: d.lastSeenAt,
			current: d.id === me?.id,
			via: d.via ?? "pairing",
		})),
		pairing:
			access.pairing && Date.parse(access.pairing.expiresAt) > at.getTime()
				? { expiresAt: access.pairing.expiresAt }
				: null,
	};
}

/** Whether a token names a live device. Reads only; the proxy uses resolveDevice, which also refreshes it. */
export function isPairedToken(token: string | null, at: Date = new Date()): boolean {
	if (!token) return false;
	const access = readAccess();
	return access.enabled && findLiveDevice(access, token, at) !== null;
}
