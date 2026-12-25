import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	auditRoute,
	callerPattern,
	handlersOf,
	isCalled,
	routePath,
	UNCALLED_ROUTES_KEPT,
	uncalledRoutes,
} from "../scripts/audit-api-routes.ts";

const metrics = (source: string, file = "app/api/x/route.ts") => auditRoute({ file, source }).map((f) => f.metric);

const BARE = `import { saveThing } from "@/src/server";
export async function POST(req: Request) {
	const body = await req.json().catch(() => null);
	return Response.json({ ok: saveThing(body) });
}
export async function GET() {
	try {
		return Response.json({});
	} catch (err) {
		return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
	}
}`;

const WRAPPED = `import { apiRoute, readJsonBody } from "@/src/server/api-route";
import { saveThing } from "@/src/server/things";
export const POST = apiRoute(async function POST(req: Request) {
	return Response.json({ ok: saveThing(await readJsonBody(req)) });
});
export const GET = apiRoute(async function GET() {
	return Response.json({});
});`;

describe("audit-api-routes", () => {
	it("names the route a file serves", () => {
		assert.equal(routePath("app/api/chats/[id]/turn/route.ts"), "/api/chats/[id]/turn");
	});

	it("finds declared, wrapped and aliased handlers", () => {
		assert.deepEqual(
			handlersOf(BARE).map((h) => [h.method, h.wrapped]),
			[
				["GET", false],
				["POST", false],
			],
		);
		assert.deepEqual(
			handlersOf(WRAPPED).map((h) => [h.method, h.wrapped]),
			[
				["GET", true],
				["POST", true],
			],
		);
		const aliased = handlersOf("async function answer() { return new Response(); }\nexport const GET = answer;");
		assert.deepEqual(
			aliased.map((h) => [h.method, h.wrapped]),
			[["GET", false]],
		);
	});

	it("counts every problem in a bare handler", () => {
		assert.deepEqual(metrics(BARE).sort(), [
			"megaBarrelImports",
			"missingBodyLimits",
			"missingCacheControl",
			"missingCacheControl",
			"missingErrorBoundaries",
			"rawErrorLeaks",
			"unboundedBodyReads",
		]);
	});

	it("finds nothing in a wrapped handler", () => {
		assert.deepEqual(metrics(WRAPPED), []);
	});

	it("lets a domain error's own message through, but not a bare Error's", () => {
		const guarded = `if (err instanceof CheatsheetParseError) return Response.json({ message: err.message }, { status: 422 });`;
		const bare = `if (err instanceof Error) return Response.json({ message: err.message }, { status: 500 });`;
		assert.deepEqual(metrics(`${WRAPPED}\n${guarded}`), []);
		assert.deepEqual(metrics(`${WRAPPED}\n${bare}`), ["rawErrorLeaks"]);
	});

	it("wants an ETag or immutable on a content-addressed asset", () => {
		const asset = `import { apiRoute } from "@/src/server/api-route";
export const GET = apiRoute(async function GET() { return new Response("x"); });`;
		assert.deepEqual(metrics(asset, "app/api/blob/[hash]/route.ts"), ["missingCacheControl"]);
		assert.deepEqual(metrics(`${asset}\nconst etag = "x";`, "app/api/blob/[hash]/route.ts"), []);
	});
});

describe("callers", () => {
	it("matches a path written out or interpolated, and not a longer path", () => {
		assert.ok(callerPattern("/api/chats/[id]/turn").test("fetch(`/api/chats/${id}/turn`)"));
		assert.ok(callerPattern("/api/chats/[id]").test('fetch("/api/chats/" + id)'));
		assert.ok(callerPattern("/api/watch").test('fetch("/api/watch?x=1")'));
		assert.ok(!callerPattern("/api/watch").test('fetch("/api/watch/prep")'));
	});

	it("follows a helper that joins a parent path and a literal tail", () => {
		const callers = [
			{ file: "components/session/http.ts", text: "return `/api/chats/${encodeURIComponent(chatId)}${suffix}`;" },
			{ file: "components/session/model.ts", text: 'fetch(chatPath(this.chatId, "/stream"))' },
		];
		assert.ok(isCalled("/api/chats/[id]/stream", "app/api/chats/[id]/stream/route.ts", callers));
		assert.ok(!isCalled("/api/chats/[id]/steer", "app/api/chats/[id]/steer/route.ts", callers));
	});

	it("does not count a route as its own caller", () => {
		const own = { file: "app/api/x/route.ts", text: 'const self = "/api/x";' };
		assert.equal(uncalledRoutes([{ file: own.file, source: own.text }], [own]).length, 1);
	});

	it("gives every kept route a reason", () => {
		for (const reason of Object.values(UNCALLED_ROUTES_KEPT)) assert.ok(reason.length > 20);
	});
});

describe("the working tree", () => {
	it("has no violations", async () => {
		const { auditWorkingTree } = await import("../scripts/audit-api-routes.ts");
		assert.deepEqual(auditWorkingTree().findings, []);
	});
});
