import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after } from "node:test";

export const scratchHome = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-test-"));

for (const name of Object.keys(process.env)) if (/_API_KEY$|^LANNA_/.test(name)) delete process.env[name];
process.env.LANNA_DATA_DIR = path.join(scratchHome, "data");
process.env.LANNA_AUTH_FILE = path.join(scratchHome, "auth.json");
process.env.HOME = scratchHome;
globalThis.fetch = Object.assign(
	async (address: RequestInfo | URL) => {
		throw new Error(`A test may not use the network: ${String(address)}`);
	},
	{ preconnect: () => {} },
);

after(() => fs.rmSync(scratchHome, { recursive: true, force: true }));
