import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));
const TSC_BIN = path.join(REPO_ROOT, "node_modules", "typescript", "bin", "tsc");
const LOCAL_TSGO_BIN = path.join(REPO_ROOT, "node_modules", ".bin", process.platform === "win32" ? "tsgo.exe" : "tsgo");

const extraArgs = process.argv.slice(2);
const forceTsc = process.env.TYPECHECK_USE_TSC === "1";

function runTsgo(args) {
	const executable = fs.existsSync(LOCAL_TSGO_BIN) ? LOCAL_TSGO_BIN : "tsgo";
	return spawnSync(executable, ["--noEmit", ...args], {
		cwd: REPO_ROOT,
		stdio: "inherit",
		shell: false,
	});
}

function runTsc(args) {
	return spawnSync(process.execPath, [TSC_BIN, "--noEmit", ...args], {
		cwd: REPO_ROOT,
		stdio: "inherit",
		shell: false,
	});
}

if (!forceTsc) {
	const tsgoResult = runTsgo(extraArgs);
	const errorCode = tsgoResult.error && "code" in tsgoResult.error ? tsgoResult.error.code : null;
	if (errorCode !== "ENOENT") {
		process.exit(tsgoResult.status ?? 1);
	}
}

const tscResult = runTsc(extraArgs);
process.exit(tscResult.status ?? 1);
