// Can the packaged server start a request to every provider, with only the modules it was packaged with?
//
//   smoke-provider-runtime.mjs [--standalone <packaged server folder>] [--runtime <Node or Electron>]

import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { withCleanHome } from "./lib/clean-home.mjs";

const PROBE = path.join(import.meta.dirname, "lib", "provider-probe.mjs");
const PACKAGED_SERVER = path.join(import.meta.dirname, "..", ".next", "standalone");
const TIME_LIMIT_MS = 30_000;

export function checkProviders(server = PACKAGED_SERVER, runtime = process.execPath) {
	return withCleanHome(async ({ home, env }) => {
		const { stdout } = await promisify(execFile)(runtime, [PROBE, path.resolve(server)], {
			cwd: home,
			env,
			timeout: TIME_LIMIT_MS,
			killSignal: "SIGKILL",
		});
		if (!stdout.includes("providers ready")) throw new Error(`The provider check stopped early:\n${stdout}`);
		return stdout.trim();
	});
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const { values } = parseArgs({ options: { standalone: { type: "string" }, runtime: { type: "string" } } });
	try {
		console.log(await checkProviders(values.standalone, values.runtime));
	} catch (error) {
		console.error(error);
		process.exitCode = 1;
	}
}
