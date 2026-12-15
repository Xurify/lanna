import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { Type } from "typebox";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-api-route-"));
process.env.LANNA_DATA_DIR = TMP_DATA;

const { apiRoute, ApiError, IMMUTABLE, publicErrorMessage, readJson, readJsonBody, SERVER_ERROR, tzOf, tzOffset } =
	await import("../src/server/api-route.ts");
const { BODY_LIMITS } = await import("../src/server/body-limit.ts");
const access = await import("../src/server/remote-access-store.ts");
const { proxy } = await import("../proxy.ts");

after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

const post = (body: BodyInit | null, headers: Record<string, string> = { "content-type": "application/json" }) =>
	new Request("http://localhost/api/x", { method: "POST", headers, body, duplex: "half" } as RequestInit);

const streamOf = (bytes: number) => {
	const chunk = new Uint8Array(16 * 1024).fill(0x20);
	let sent = 0;
	return new ReadableStream<Uint8Array>({
		pull(controller) {
			if (sent >= bytes) return controller.close();
			sent += chunk.byteLength;
			controller.enqueue(chunk);
		},
	});
};

const echo = apiRoute({ maxBytes: 64 * 1024 }, async (request: Request) =>
	Response.json({ body: await readJsonBody(request) }),
);

describe("apiRoute bounds the body", () => {
	it("passes a body under the limit through to the handler", async () => {
		const response = await echo(post(JSON.stringify({ a: 1 })));
		assert.equal(response.status, 200);
		assert.deepEqual(await response.json(), { body: { a: 1 } });
	});

	it("answers 413 to a chunked body with no Content-Length once it passes the limit", async () => {
		let reached = false;
		const route = apiRoute({ maxBytes: 64 * 1024 }, async (_request: Request) => {
			reached = true;
			return new Response("ok");
		});
		const response = await route(post(streamOf(256 * 1024)));
		assert.equal(response.status, 413);
		assert.equal(reached, false);
		assert.equal(response.headers.get("cache-control"), "no-store");
	});

	it("answers 413 when Content-Length announces too much", async () => {
		const request = post("{}", { "content-type": "application/json", "content-length": String(BODY_LIMITS.json + 1) });
		const response = await apiRoute(async (_request: Request) => new Response("ok"))(request);
		assert.equal(response.status, 413);
	});

	it("leaves a GET alone", async () => {
		const route = apiRoute(async (request: Request) => new Response(request.method));
		assert.equal(await (await route(new Request("http://localhost/api/x"))).text(), "GET");
	});
});

describe("apiRoute errors", () => {
	it("sends an ApiError's status, message and fields", async () => {
		const route = apiRoute(async (_request: Request) => {
			throw new ApiError(409, "Already running.", { code: "busy" });
		});
		const response = await route(post("{}"));
		assert.equal(response.status, 409);
		assert.deepEqual(await response.json(), { error: "Already running.", message: "Already running.", code: "busy" });
	});

	it("answers 500 with a fixed message and logs the cause without keys or paths", async () => {
		const logged: string[] = [];
		const original = console.error;
		console.error = (line: string) => logged.push(line);
		try {
			const route = apiRoute(async (_request: Request) => {
				throw new Error("open C:\\Users\\someone\\lanna\\auth.json failed with sk-ant-abcdefghijklmnopqrstuvwx");
			});
			const response = await route(post("{}"));
			assert.equal(response.status, 500);
			const body = (await response.json()) as { error: string };
			assert.equal(body.error, SERVER_ERROR);
			assert.equal(logged.length, 1);
			assert.doesNotMatch(logged[0]!, /someone|sk-ant-abc/);
		} finally {
			console.error = original;
		}
	});

	it("rethrows Next's own control-flow errors", async () => {
		const redirect = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/x;307;" });
		const route = apiRoute(async (_request: Request) => {
			throw redirect;
		});
		await assert.rejects(route(post("{}")), (err) => err === redirect);
	});

	it("keeps only a scrubbed first line of an error for the learner", () => {
		assert.equal(publicErrorMessage(new Error("Model refused\nat /home/me/app.ts:3")), "Model refused");
		assert.equal(publicErrorMessage(new Error("Bearer abcdefghijklmnop is invalid")), "[key hidden] is invalid");
		assert.equal(publicErrorMessage(new Error("read /Users/me/x.json")), "read [path]");
		assert.equal(publicErrorMessage("", "Fallback."), "Fallback.");
		assert.equal(publicErrorMessage(new Error("x".repeat(500))).length, 300);
	});
});

describe("apiRoute Cache-Control", () => {
	it("marks an answer no-store when the handler set none", async () => {
		const response = await apiRoute(async (_request: Request) => Response.json({}))(
			new Request("http://localhost/api/x"),
		);
		assert.equal(response.headers.get("cache-control"), "no-store");
	});

	it("keeps the handler's own header", async () => {
		const route = apiRoute(async (_request: Request) => new Response("x", { headers: { "Cache-Control": IMMUTABLE } }));
		assert.equal((await route(new Request("http://localhost/api/x"))).headers.get("cache-control"), IMMUTABLE);
	});

	it("sets it on a response whose headers are immutable", async () => {
		const route = apiRoute(async (_request: Request) => Response.redirect("http://localhost/elsewhere", 307));
		assert.equal((await route(new Request("http://localhost/api/x"))).headers.get("cache-control"), "no-store");
	});
});

describe("readJsonBody and readJson", () => {
	it("refuses a form or file body with 415", async () => {
		const route = apiRoute(async (request: Request) => Response.json(await readJsonBody(request)));
		const form = await route(post("a=1", { "content-type": "application/x-www-form-urlencoded" }));
		assert.equal(form.status, 415);
		const plain = await route(post('{"ok":true}', { "content-type": "text/plain;charset=UTF-8" }));
		assert.equal(plain.status, 200);
	});

	it("gives the fallback for an empty or malformed body", async () => {
		assert.equal(await readJsonBody(post("{not json")), null);
		assert.deepEqual(await readJsonBody(post(""), {}), {});
	});

	it("counts a chunked body it reads directly", async () => {
		await assert.rejects(readJsonBody(post(streamOf(BODY_LIMITS.json + 32 * 1024))), (err) => {
			assert.ok(err instanceof ApiError);
			assert.equal(err.status, 413);
			return true;
		});
	});

	it("checks the shape and answers 400 with the route's own message", async () => {
		const Body = Type.Object({ enabled: Type.Boolean() });
		const route = apiRoute(async (request: Request) =>
			Response.json(await readJson(request, Body, "body must be {enabled: boolean}")),
		);
		assert.deepEqual(await (await route(post('{"enabled":true}'))).json(), { enabled: true });
		for (const bad of ['{"enabled":"yes"}', "{broken", ""]) {
			const response = await route(post(bad));
			assert.equal(response.status, 400);
			assert.equal(((await response.json()) as { error: string }).error, "body must be {enabled: boolean}");
		}
	});
});

describe("time-zone offsets", () => {
	it("accepts a finite offset within ±14 hours", () => {
		assert.equal(tzOffset(-120), -120);
		assert.equal(tzOffset(840), 840);
		assert.equal(tzOffset(841), undefined);
		assert.equal(tzOffset(Number.NaN), undefined);
		assert.equal(tzOffset("60"), undefined);
	});

	it("reads the tz query, a missing one as 0", () => {
		assert.equal(tzOf(new Request("http://localhost/api/x?tz=-60")), -60);
		assert.equal(tzOf(new Request("http://localhost/api/x")), 0);
		assert.equal(tzOf(new Request("http://localhost/api/x?tz=abc")), undefined);
	});
});

describe("readAccess reads the file again only when it changed", () => {
	const FILE = path.join(TMP_DATA, "access.json");

	it("returns the same frozen object while the file is unchanged", () => {
		fs.writeFileSync(FILE, JSON.stringify({ enabled: false, devices: [] }));
		const first = access.readAccess();
		assert.equal(access.readAccess(), first);
		assert.ok(Object.isFrozen(first) && Object.isFrozen(first.devices));
	});

	it("sees a write made by another process", () => {
		fs.writeFileSync(FILE, JSON.stringify({ enabled: true, devices: [] }));
		assert.equal(access.readAccess().enabled, true);
		fs.rmSync(FILE);
		assert.equal(access.readAccess().enabled, false);
	});

	it("sees its own writes", async () => {
		await access.enableRemoteAccess({ issueThisComputer: true });
		assert.equal(access.readAccess().devices.length, 1);
		await access.disableRemoteAccess();
		assert.equal(access.readAccess().enabled, false);
	});
});

describe("proxy refuses a write from another website", () => {
	const call = (method: string, site?: string) =>
		proxy(
			new NextRequest("http://127.0.0.1:3010/api/settings/agent", {
				method,
				headers: { host: "127.0.0.1:3010", ...(site ? { "sec-fetch-site": site } : {}) },
			}),
		);

	it("answers 403 to a cross-site or same-site POST", async () => {
		for (const site of ["cross-site", "same-site"]) {
			const response = await call("POST", site);
			assert.equal(response.status, 403);
			assert.equal(((await response.json()) as { error: string }).error, "cross_site");
		}
	});

	it("lets the app's own pages, scripts without the header, and reads through", async () => {
		for (const [method, site] of [
			["POST", "same-origin"],
			["POST", "none"],
			["POST", undefined],
			["GET", "cross-site"],
		] as const) {
			assert.notEqual((await call(method, site)).status, 403, `${method} ${site}`);
		}
	});
});
