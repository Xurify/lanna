/**
 * Audits every app/api route handler.
 *
 *   bun scripts/audit-api-routes.ts                    the working tree; exits 1 on any violation
 *   bun scripts/audit-api-routes.ts --compare <ref>    a before/after table against a commit
 *   bun scripts/audit-api-routes.ts --build            also times `next build`
 *   bun scripts/audit-api-routes.ts --live <url>       also probes a running server (use a sandbox:
 *     bun run sandbox:run -- --prod -- bun scripts/audit-api-routes.ts --live {URL})
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const API_DIR = "app/api";
const HANDLER_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const;
const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const CALLER_DIRS = ["app", "components", "lib", "src", "electron", "public", "scripts"];
const CALLER_EXTENSIONS = /\.(?:ts|tsx|js|mjs|cjs|html|declare)$/;

/**
 * Routes nothing in the repo fetches, and why each stays. A route with no
 * caller that is not listed here is a violation: delete it or say why it stays.
 */
export const UNCALLED_ROUTES_KEPT: Record<string, string> = {
	"/api/access/logout":
		"The one way a paired browser clears its own HttpOnly device cookie; the cookie cannot be removed from page script.",
};

export type Metric =
	| "megaBarrelImports"
	| "missingBodyLimits"
	| "unboundedBodyReads"
	| "missingErrorBoundaries"
	| "rawErrorLeaks"
	| "missingCacheControl"
	| "uncalledRoutes";

export const METRIC_LABELS: Record<Metric, string> = {
	megaBarrelImports: "Imports of the `@/src/server` barrel",
	missingBodyLimits: "Handlers that read a body with no size limit",
	unboundedBodyReads: "Body reads that do not count bytes (a chunked body passes)",
	missingErrorBoundaries: "Handlers with no error boundary",
	rawErrorLeaks: "Error messages sent to the client unscrubbed",
	missingCacheControl: "Handlers that can answer without Cache-Control",
	uncalledRoutes: "Routes with no caller and no reason to stay",
};

export type Finding = { metric: Metric; route: string; detail: string };
export type RouteFile = { file: string; source: string };

/** `/api/chats/[id]/turn` for `app/api/chats/[id]/turn/route.ts`. */
export function routePath(file: string): string {
	return `/${path.posix.dirname(file.split(path.sep).join("/")).replace(/^app\//, "")}`;
}

type Handler = { method: string; wrapped: boolean; body: string };

/** Each exported handler, whether it goes through apiRoute, and the text of its function. */
export function handlersOf(source: string): Handler[] {
	const handlers: Handler[] = [];
	for (const method of HANDLER_METHODS) {
		const declared = new RegExp(`^export (?:async )?function ${method}\\b`, "m").exec(source);
		if (declared) {
			handlers.push({ method, wrapped: false, body: functionText(source, declared.index) });
			continue;
		}
		const assigned = new RegExp(`^export const ${method}\\s*=\\s*([\\w$]+)`, "m").exec(source);
		if (!assigned) continue;
		if (assigned[1] === "apiRoute") {
			handlers.push({ method, wrapped: true, body: functionText(source, assigned.index) });
			continue;
		}
		const target = new RegExp(`^(?:export )?(?:async )?function ${assigned[1]}\\b`, "m").exec(source);
		handlers.push({ method, wrapped: false, body: target ? functionText(source, target.index) : source });
	}
	return handlers;
}

/** From `start` to the brace that closes the first block opened after it. */
function functionText(source: string, start: number): string {
	const open = source.indexOf("{", source.indexOf(")", start));
	if (open < 0) return source.slice(start);
	let depth = 0;
	for (let i = open; i < source.length; i += 1) {
		const ch = source[i];
		if (ch === "{") depth += 1;
		else if (ch === "}" && --depth === 0) return source.slice(start, i + 1);
	}
	return source.slice(start);
}

const BODY_READ =
	/\b(?:req|request)\.(?:json|text|formData|arrayBuffer|blob)\(|\b(?:req|request)\.body\b|readJsonBody\(|readJson\(/;
const SIZE_CHECK = /\bbodyTooLarge\(|\breadBoundedBody\(/;
const COUNTED_READ = /\breadBoundedBody\(/;
const RAW_ERROR = [
	/\b(\w+) instanceof Error \? \1\.message\b/,
	/\bString\((?:err|error|e|cause)\)/,
	/\bmessage: (?:err|error|e)\.message\b/,
];
/** An error class of the route's own domain, whose message is written for the learner. */
const LEARNER_ERROR_GUARD = /\binstanceof (?!Error\b)\w+Error\)/;
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function auditRoute({ file, source }: RouteFile): Finding[] {
	const route = routePath(file);
	const findings: Finding[] = [];
	const add = (metric: Metric, detail: string) => findings.push({ metric, route, detail });

	if (/from ["']@\/src\/server["']/.test(source)) add("megaBarrelImports", "imports @/src/server");
	for (const line of source.split("\n")) {
		const leak = RAW_ERROR.map((pattern) => pattern.exec(line)).find(Boolean);
		if (leak && !LEARNER_ERROR_GUARD.test(line)) add("rawErrorLeaks", leak[0]);
	}
	const assetRoute = /\[hash\]/.test(route);
	for (const handler of handlersOf(source)) {
		const reads = BODY_READ.test(handler.body);
		if (MUTATING.has(handler.method) && reads && !handler.wrapped) {
			if (!SIZE_CHECK.test(handler.body)) add("missingBodyLimits", handler.method);
			if (!COUNTED_READ.test(handler.body)) add("unboundedBodyReads", handler.method);
		}
		if (!handler.wrapped && !/\btry\s*\{/.test(handler.body)) add("missingErrorBoundaries", handler.method);
		const setsCacheControl = /cache-control/i.test(handler.body) || /cache-control/i.test(source);
		if (!handler.wrapped && !setsCacheControl) add("missingCacheControl", handler.method);
		if (assetRoute && handler.method === "GET" && !/immutable|etag/i.test(source)) {
			add("missingCacheControl", `${handler.method}: a content-addressed asset with no ETag or immutable`);
		}
	}
	return findings;
}

/** A pattern that finds `route` written in a caller, a `[param]` segment standing for any value or interpolation. */
export function callerPattern(route: string): RegExp {
	const segments = route
		.split("/")
		.slice(1)
		.map((segment) =>
			/^\[.+\]$/.test(segment)
				? "(?:\\$\\{[^}]+\\}|[^/\"'`?#\\s]+|[\"'`]\\s*\\+)"
				: segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
		);
	return new RegExp(`/${segments.join("/")}(?![\\w-]|/[\\w\\[$])`);
}

export type CallerFile = { file: string; text: string };

/**
 * Whether anything but the route's own file names it: the path written out, or
 * built by a helper that joins a parent path and a literal tail
 * (`chatPath(id, "/stream")` for `/api/chats/[id]/stream`).
 */
export function isCalled(route: string, ownFile: string, callers: CallerFile[]): boolean {
	const others = callers.filter((caller) => caller.file !== ownFile);
	if (others.some((caller) => callerPattern(route).test(caller.text))) return true;
	const tail = /^(.*\/\[[^\]]+\])((?:\/[^[\]/]+)+)$/.exec(route);
	if (!tail) return false;
	const [, parent, rest] = tail;
	const literal = new RegExp(`["'\`]${escapeRegExp(rest!)}["'\`]`);
	return (
		others.some((caller) => literal.test(caller.text)) &&
		others.some((caller) => callerPattern(parent!).test(caller.text))
	);
}

export function uncalledRoutes(routes: RouteFile[], callers: CallerFile[]): Finding[] {
	return routes
		.map((route) => ({ route: routePath(route.file), file: route.file }))
		.filter(({ route, file }) => !(route in UNCALLED_ROUTES_KEPT) && !isCalled(route, file, callers))
		.map(({ route }) => ({ metric: "uncalledRoutes" as const, route, detail: "nothing in the repo calls it" }));
}

function git(args: string[]): string {
	const result = spawnSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
	if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
	return result.stdout;
}

type Tree = { list: (dir: string) => string[]; read: (file: string) => string };

function workingTree(): Tree {
	const walk = (dir: string): string[] =>
		fs.existsSync(path.join(ROOT, dir))
			? fs
					.readdirSync(path.join(ROOT, dir), { withFileTypes: true })
					.flatMap((entry) =>
						entry.isDirectory()
							? entry.name === "node_modules" || entry.name.startsWith(".")
								? []
								: walk(`${dir}/${entry.name}`)
							: [`${dir}/${entry.name}`],
					)
			: [];
	return { list: walk, read: (file) => fs.readFileSync(path.join(ROOT, file), "utf8") };
}

function commitTree(ref: string): Tree {
	const files = git(["ls-tree", "-r", "--name-only", ref]).split("\n").filter(Boolean);
	return {
		list: (dir) => files.filter((file) => file.startsWith(`${dir}/`)),
		read: (file) => git(["show", `${ref}:${file}`]),
	};
}

export function auditTree(tree: Tree): { routes: number; handlers: number; findings: Finding[] } {
	const routeFiles = tree
		.list(API_DIR)
		.filter((file) => file.endsWith("/route.ts"))
		.map((file) => ({ file, source: tree.read(file) }));
	const findings = routeFiles.flatMap(auditRoute);
	const callers = CALLER_DIRS.flatMap((dir) => tree.list(dir))
		.filter((file) => CALLER_EXTENSIONS.test(file))
		.map((file) => ({ file, text: tree.read(file) }));
	findings.push(...uncalledRoutes(routeFiles, callers));
	return {
		routes: routeFiles.length,
		handlers: routeFiles.reduce((sum, route) => sum + handlersOf(route.source).length, 0),
		findings,
	};
}

export const auditWorkingTree = () => auditTree(workingTree());

const countOf = (findings: Finding[], metric: Metric) => findings.filter((f) => f.metric === metric).length;

function table(columns: { title: string; findings: Finding[] }[]): string {
	const header = `| Check | ${columns.map((c) => c.title).join(" | ")} |`;
	const rule = `|---|${columns.map(() => "---:").join("|")}|`;
	const rows = (Object.keys(METRIC_LABELS) as Metric[]).map(
		(metric) => `| ${METRIC_LABELS[metric]} | ${columns.map((c) => countOf(c.findings, metric)).join(" | ")} |`,
	);
	return [header, rule, ...rows].join("\n");
}

type Probe = { name: string; expect: string; status: number; pass: boolean; note?: string };

function send(
	base: URL,
	options: { method: string; path: string; headers?: Record<string, string>; chunks?: Buffer[]; body?: string },
): Promise<{ status: number; headers: http.IncomingHttpHeaders; text: string }> {
	return new Promise((resolve, reject) => {
		const request = http.request(
			{
				host: base.hostname,
				port: base.port,
				method: options.method,
				path: options.path,
				headers: options.headers,
				timeout: 20_000,
			},
			(response) => {
				let text = "";
				response.setEncoding("utf8");
				response.on("data", (chunk) => (text += chunk));
				response.on("end", () => resolve({ status: response.statusCode ?? 0, headers: response.headers, text }));
			},
		);
		request.on("timeout", () => request.destroy(new Error(`${options.method} ${options.path} timed out`)));
		// A server that answers 413 mid-upload may close the socket on the rest of the body.
		request.on("error", (err: NodeJS.ErrnoException) =>
			err.code === "EPIPE" || err.code === "ECONNRESET" ? undefined : reject(err),
		);
		if (options.chunks) {
			for (const chunk of options.chunks) request.write(chunk);
			request.end();
		} else {
			request.end(options.body);
		}
	});
}

export async function liveProbes(url: string): Promise<Probe[]> {
	const base = new URL(url);
	const host = base.host;
	const json = { host, "content-type": "application/json" };
	const write = "/api/activity/abort";
	const probes: Probe[] = [];
	const check = async (
		name: string,
		expect: string,
		run: () => ReturnType<typeof send>,
		ok: (r: Awaited<ReturnType<typeof send>>) => boolean,
	) => {
		const response = await run();
		probes.push({ name, expect, status: response.status, pass: ok(response), note: response.text.slice(0, 120) });
	};

	await check(
		"Malformed JSON",
		"400 with a JSON error",
		() => send(base, { method: "POST", path: write, headers: json, body: '{"kind":' }),
		(r) => r.status === 400 && /"error"/.test(r.text),
	);
	await check(
		"Chunked 1 MB body, no Content-Length",
		"413",
		() =>
			send(base, {
				method: "POST",
				path: write,
				headers: json,
				chunks: Array.from({ length: 16 }, () => Buffer.alloc(64 * 1024, 0x20)),
			}),
		(r) => r.status === 413,
	);
	await check(
		"Form body to a JSON route",
		"415",
		() =>
			send(base, {
				method: "POST",
				path: write,
				headers: { host, "content-type": "application/x-www-form-urlencoded" },
				body: "kind=turn",
			}),
		(r) => r.status === 415,
	);
	await check(
		"POST from another website",
		"403 cross_site",
		() => send(base, { method: "POST", path: write, headers: { ...json, "sec-fetch-site": "cross-site" }, body: "{}" }),
		(r) => r.status === 403 && /cross_site/.test(r.text),
	);
	await check(
		"Request for another host name",
		"refused (401 or 403)",
		() => send(base, { method: "GET", path: "/api/settings", headers: { host: "lanna.example.com" } }),
		(r) => r.status === 401 || r.status === 403,
	);
	await check(
		"Request through a proxy",
		"refused (401 or 403)",
		() =>
			send(base, { method: "GET", path: "/api/settings", headers: { host, forwarded: "for=203.0.113.7;proto=https" } }),
		(r) => r.status === 401 || r.status === 403,
	);
	await check(
		"Private GET",
		"200 with Cache-Control: no-store",
		() => send(base, { method: "GET", path: "/api/settings", headers: { host } }),
		(r) => r.status === 200 && r.headers["cache-control"] === "no-store",
	);
	return probes;
}

function timeBuild(): number {
	const started = performance.now();
	const result = spawnSync("bun", ["run", "build"], {
		cwd: ROOT,
		stdio: "inherit",
		shell: process.platform === "win32",
	});
	if (result.status !== 0) throw new Error("next build failed");
	return Math.round(performance.now() - started);
}

async function main(args: string[]) {
	const compareAt = args.indexOf("--compare");
	const liveAt = args.indexOf("--live");
	const now = auditWorkingTree();
	const columns = [{ title: "Now", findings: now.findings }];
	if (compareAt >= 0) {
		const ref = args[compareAt + 1];
		if (!ref) throw new Error("--compare needs a commit");
		const before = auditTree(commitTree(ref));
		columns.unshift({ title: `Before (${ref.slice(0, 8)})`, findings: before.findings });
	}
	console.log(`${now.routes} route files, ${now.handlers} handlers\n`);
	console.log(table(columns));
	for (const finding of now.findings) console.log(`  ${finding.metric}: ${finding.route} ${finding.detail}`);
	for (const [route, reason] of Object.entries(UNCALLED_ROUTES_KEPT))
		console.log(`  kept with no caller: ${route}. ${reason}`);

	let failed = now.findings.length > 0;
	if (liveAt >= 0) {
		const url = args[liveAt + 1];
		if (!url) throw new Error("--live needs a server URL");
		const probes = await liveProbes(url);
		console.log(`\n| Live probe | Expected | Got | |\n|---|---|---:|---|`);
		for (const probe of probes)
			console.log(`| ${probe.name} | ${probe.expect} | ${probe.status} | ${probe.pass ? "pass" : "FAIL"} |`);
		failed ||= probes.some((probe) => !probe.pass);
	}
	if (args.includes("--build")) console.log(`\nnext build: ${(timeBuild() / 1000).toFixed(1)} s wall time`);
	console.log(`\n${now.findings.length} violations`);
	if (failed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	await main(process.argv.slice(2));
}
