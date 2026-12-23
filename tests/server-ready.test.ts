import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import http from "node:http";
import { createRequire } from "node:module";
import { describe, test } from "node:test";

const require = createRequire(import.meta.url);
const { waitUntilUp } = require("../electron/server-ready.cjs") as {
	waitUntilUp: (
		url: string,
		options?: {
			child?: EventEmitter & { stdout?: EventEmitter; exitCode?: number | null; signalCode?: string | null };
			timeoutMs?: number;
		},
	) => Promise<boolean>;
};

function startTestServer(): Promise<{ server: http.Server; url: string }> {
	return new Promise((resolve, reject) => {
		const server = http.createServer((_request, response) => {
			response.writeHead(200);
			response.end("ok");
		});
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			if (!address || typeof address === "string") {
				reject(new Error("expected TCP server address"));
				return;
			}
			resolve({ server, url: `http://127.0.0.1:${address.port}` });
		});
		server.on("error", reject);
	});
}

describe("electron/server-ready", () => {
	test("resolves immediately once the server answers", async () => {
		const { server, url } = await startTestServer();
		try {
			const ready = await waitUntilUp(url, { timeoutMs: 3_000 });
			assert.equal(ready, true);
		} finally {
			server.close();
		}
	});

	test("probes immediately when child stdout prints Ready in", async () => {
		const { server, url } = await startTestServer();
		const child = Object.assign(new EventEmitter(), {
			stdout: new EventEmitter(),
			exitCode: null,
			signalCode: null,
		});
		try {
			const pending = waitUntilUp(url, { child, timeoutMs: 3_000 });
			child.stdout.emit("data", Buffer.from(" ✓ Ready in 120ms\n"));
			const ready = await pending;
			assert.equal(ready, true);
		} finally {
			server.close();
		}
	});

	test("rejects immediately when child exits before server answers", async () => {
		const child = Object.assign(new EventEmitter(), {
			stdout: new EventEmitter(),
			exitCode: null,
			signalCode: null,
		});
		const startedAt = Date.now();
		const pending = waitUntilUp("http://127.0.0.1:1", { child, timeoutMs: 5_000 });
		setTimeout(() => child.emit("exit", 1, null), 20);
		await assert.rejects(pending, { code: "SERVER_EXITED", message: /server exited before answering/ });
		assert.ok(Date.now() - startedAt < 1_000);
	});

	test("marks a server that outlasts the deadline as slow, not exited", async () => {
		const child = Object.assign(new EventEmitter(), {
			stdout: new EventEmitter(),
			exitCode: null,
			signalCode: null,
		});
		await assert.rejects(waitUntilUp("http://127.0.0.1:1", { child, timeoutMs: 100 }), {
			code: "SERVER_SLOW",
			message: /server never answered/,
		});
	});
});
