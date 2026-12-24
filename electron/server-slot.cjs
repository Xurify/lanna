"use strict";

const fs = require("node:fs");
const path = require("node:path");

const ACTIVE_SLOT_FILE = "active-slot.json";
const ACTIVE_SLOT_STATUS_FILE = "active-slot-status.json";
const VALID_SLOTS = new Set(["a", "b"]);

function serverRoot(resourcesPath) {
	return path.join(resourcesPath, "server");
}

function activeSlotPath(resourcesPath) {
	return path.join(serverRoot(resourcesPath), ACTIVE_SLOT_FILE);
}

function activeSlotStatusPath(resourcesPath) {
	return path.join(serverRoot(resourcesPath), ACTIVE_SLOT_STATUS_FILE);
}

function standaloneDir(resourcesPath) {
	return path.join(serverRoot(resourcesPath), "standalone");
}

function slotDir(resourcesPath, slot) {
	if (slot === "standalone") return standaloneDir(resourcesPath);
	if (!VALID_SLOTS.has(slot)) return null;
	return path.join(serverRoot(resourcesPath), "slots", slot);
}

function readActiveSlot(resourcesPath) {
	try {
		const raw = JSON.parse(fs.readFileSync(activeSlotPath(resourcesPath), "utf8"));
		if (!raw || typeof raw !== "object") return null;
		const slot = raw.slot;
		if (slot !== "standalone" && !VALID_SLOTS.has(slot)) return null;
		return {
			slot,
			generation: Number.isInteger(raw.generation) ? raw.generation : 0,
			buildId: typeof raw.buildId === "string" ? raw.buildId : null,
			version: typeof raw.version === "string" ? raw.version : null,
			previousSlot:
				raw.previousSlot === "standalone" || VALID_SLOTS.has(raw.previousSlot) ? raw.previousSlot : "standalone",
			deployedAt: typeof raw.deployedAt === "string" ? raw.deployedAt : null,
		};
	} catch {
		return null;
	}
}

function resolveServerSelection(resourcesPath) {
	const active = readActiveSlot(resourcesPath);
	if (active) {
		const candidate = slotDir(resourcesPath, active.slot);
		if (candidate && fs.existsSync(path.join(candidate, "server.js"))) {
			return {
				slot: active.slot,
				generation: active.generation,
				buildId: active.buildId,
				previousSlot: active.previousSlot,
				dir: candidate,
				entry: path.join(candidate, "server.js"),
			};
		}
	}
	const fallback = standaloneDir(resourcesPath);
	return {
		slot: "standalone",
		generation: active?.generation ?? 0,
		buildId: null,
		previousSlot: null,
		dir: fallback,
		entry: path.join(fallback, "server.js"),
	};
}

function writeJsonAtomic(filePath, data) {
	fs.mkdirSync(path.dirname(filePath), { recursive: true });
	const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
	fs.writeFileSync(tmpPath, `${JSON.stringify(data)}\n`, "utf8");
	fs.renameSync(tmpPath, filePath);
}

function writeActiveSlot(resourcesPath, meta) {
	writeJsonAtomic(activeSlotPath(resourcesPath), meta);
}

function writeSlotStatus(resourcesPath, status) {
	try {
		writeJsonAtomic(activeSlotStatusPath(resourcesPath), status);
	} catch {}
}

function readSlotStatus(resourcesPath) {
	try {
		return JSON.parse(fs.readFileSync(activeSlotStatusPath(resourcesPath), "utf8"));
	} catch {
		return null;
	}
}

function rollbackActiveSlot(resourcesPath, failedMeta) {
	const targetSlot =
		failedMeta?.previousSlot && failedMeta.previousSlot !== failedMeta.slot ? failedMeta.previousSlot : "standalone";
	const candidate = slotDir(resourcesPath, targetSlot);
	const resolvedSlot = candidate && fs.existsSync(path.join(candidate, "server.js")) ? targetSlot : "standalone";
	const rolledBack = {
		slot: resolvedSlot,
		generation: (failedMeta?.generation ?? 0) + 1,
		buildId: null,
		version: failedMeta?.version ?? null,
		previousSlot: "standalone",
		deployedAt: new Date().toISOString(),
		rolledBackFrom: failedMeta?.slot ?? null,
	};
	writeActiveSlot(resourcesPath, rolledBack);
	return rolledBack;
}

module.exports = {
	ACTIVE_SLOT_FILE,
	ACTIVE_SLOT_STATUS_FILE,
	VALID_SLOTS,
	serverRoot,
	activeSlotPath,
	activeSlotStatusPath,
	standaloneDir,
	slotDir,
	readActiveSlot,
	resolveServerSelection,
	writeJsonAtomic,
	writeActiveSlot,
	writeSlotStatus,
	readSlotStatus,
	rollbackActiveSlot,
};
