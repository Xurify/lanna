import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import zlib from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const DEFAULT_ROUTE_GZIP_KB = 500;
export const DEFAULT_ROUTE_RAW_KB = 1600;
export const ROUTE_OVERRIDES = {
	"/chat/[id]": { gzipKb: 1000, rawKb: 3000 },
	"/watch": { gzipKb: 650, rawKb: 2100 },
	"/notes": { gzipKb: 520, rawKb: 1650 },
};

function normalizeChunkPath(chunkPath) {
	return chunkPath.replace(/^\/_next\//, "").replace(/^\/+/, "");
}

function loadClientReferenceManifest(manifestFile, pageKey) {
	if (!fs.existsSync(manifestFile)) return null;
	const source = fs.readFileSync(manifestFile, "utf8");
	const sandbox = { globalThis: {} };
	vm.runInNewContext(source, sandbox);
	return sandbox.globalThis.__RSC_MANIFEST?.[pageKey] ?? null;
}

export function measureRouteBundles(nextDir = path.join(ROOT, ".next"), options = {}) {
	const defaultGzipKb = options.budgetGzipKb ?? DEFAULT_ROUTE_GZIP_KB;
	const defaultRawKb = options.budgetRawKb ?? DEFAULT_ROUTE_RAW_KB;
	const overrides = options.overrides ?? ROUTE_OVERRIDES;

	const buildManifestPath = path.join(nextDir, "build-manifest.json");
	const routesManifestPath = path.join(nextDir, "app-path-routes-manifest.json");
	if (!fs.existsSync(buildManifestPath) || !fs.existsSync(routesManifestPath)) {
		throw new Error(`Next.js build manifests missing in ${nextDir}; run \`bun run build\` first.`);
	}

	const buildManifest = JSON.parse(fs.readFileSync(buildManifestPath, "utf8"));
	const routesManifest = JSON.parse(fs.readFileSync(routesManifestPath, "utf8"));

	const sharedBaseChunks = new Set(
		[...(buildManifest.polyfillFiles ?? []), ...(buildManifest.rootMainFiles ?? [])]
			.filter((entry) => typeof entry === "string" && entry.endsWith(".js"))
			.map(normalizeChunkPath),
	);

	const chunkSizeCache = new Map();
	const chunkSizes = (relativeChunk) => {
		const cached = chunkSizeCache.get(relativeChunk);
		if (cached) return cached;
		const fullPath = path.join(nextDir, relativeChunk);
		if (!fs.existsSync(fullPath)) {
			const missing = { raw: 0, gzip: 0, missing: true };
			chunkSizeCache.set(relativeChunk, missing);
			return missing;
		}
		const buffer = fs.readFileSync(fullPath);
		const measured = { raw: buffer.byteLength, gzip: zlib.gzipSync(buffer).byteLength, missing: false };
		chunkSizeCache.set(relativeChunk, measured);
		return measured;
	};

	const routes = [];
	const violations = [];

	for (const [pageKey, routePath] of Object.entries(routesManifest)) {
		if (!pageKey.endsWith("/page")) continue;
		if (routePath === "/_global-error" || routePath === "/_not-found") continue;

		const manifestFile = path.join(nextDir, "server", "app", `${pageKey}_client-reference-manifest.js`);
		const rscManifest = loadClientReferenceManifest(manifestFile, pageKey);
		const chunks = new Set(sharedBaseChunks);

		if (rscManifest?.entryJSFiles) {
			for (const [entryName, files] of Object.entries(rscManifest.entryJSFiles)) {
				if (!Array.isArray(files)) continue;
				if (entryName.endsWith("/layout") || entryName.endsWith("/page")) {
					for (const file of files) {
						if (typeof file === "string" && file.endsWith(".js")) chunks.add(normalizeChunkPath(file));
					}
				}
			}
		}

		let rawBytes = 0;
		let gzipBytes = 0;
		let missingChunks = 0;
		for (const chunk of chunks) {
			const measured = chunkSizes(chunk);
			rawBytes += measured.raw;
			gzipBytes += measured.gzip;
			if (measured.missing) missingChunks += 1;
		}

		const rawKb = Math.round((rawBytes / 1024) * 10) / 10;
		const gzipKb = Math.round((gzipBytes / 1024) * 10) / 10;
		const routeOverride = overrides[routePath];
		const budgetGzipKb = routeOverride?.gzipKb ?? defaultGzipKb;
		const budgetRawKb = routeOverride?.rawKb ?? defaultRawKb;
		const overGzip = gzipKb > budgetGzipKb;
		const overRaw = rawKb > budgetRawKb;

		const record = {
			route: routePath,
			chunks: chunks.size,
			rawKb,
			gzipKb,
			budgetGzipKb,
			budgetRawKb,
			missingChunks,
			ok: !overGzip && !overRaw && missingChunks === 0,
		};
		routes.push(record);

		if (overGzip) {
			violations.push(`${routePath}: ${gzipKb} kB gzip exceeds budget ${budgetGzipKb} kB`);
		}
		if (overRaw) {
			violations.push(`${routePath}: ${rawKb} kB raw exceeds budget ${budgetRawKb} kB`);
		}
		if (missingChunks > 0) {
			violations.push(`${routePath}: ${missingChunks} manifest chunk(s) missing from ${nextDir}`);
		}
	}

	routes.sort((left, right) => right.gzipKb - left.gzipKb || left.route.localeCompare(right.route));

	let sharedRaw = 0;
	let sharedGzip = 0;
	for (const chunk of sharedBaseChunks) {
		const measured = chunkSizes(chunk);
		sharedRaw += measured.raw;
		sharedGzip += measured.gzip;
	}

	return {
		ok: violations.length === 0,
		shared: {
			chunks: sharedBaseChunks.size,
			rawKb: Math.round((sharedRaw / 1024) * 10) / 10,
			gzipKb: Math.round((sharedGzip / 1024) * 10) / 10,
		},
		routes,
		violations,
	};
}

function parseBundleArgs(args) {
	let nextDir = path.join(ROOT, ".next");
	let budgetGzipKb = DEFAULT_ROUTE_GZIP_KB;
	let budgetRawKb = DEFAULT_ROUTE_RAW_KB;
	let asJson = false;
	for (let index = 0; index < args.length; index += 1) {
		const arg = args[index];
		if (arg === "--next-dir") nextDir = path.resolve(args[++index] ?? nextDir);
		else if (arg === "--budget-gzip-kb") budgetGzipKb = Number(args[++index]);
		else if (arg === "--budget-raw-kb") budgetRawKb = Number(args[++index]);
		else if (arg === "--json") asJson = true;
	}
	return { nextDir, budgetGzipKb, budgetRawKb, asJson };
}

function main() {
	const options = parseBundleArgs(process.argv.slice(2));
	const report = measureRouteBundles(options.nextDir, options);

	if (options.asJson) {
		console.log(JSON.stringify(report, null, 2));
	} else {
		console.log(
			`Shared runtime JS: ${report.shared.gzipKb} kB gzip (${report.shared.rawKb} kB raw, ${report.shared.chunks} chunks)\n`,
		);
		console.log(
			`${"route".padEnd(22)} ${"gzip kB".padStart(8)} ${"budget".padStart(8)} ${"raw kB".padStart(9)} ${"chunks".padStart(7)}`,
		);
		console.log(`${"-".repeat(22)} ${"-".repeat(8)} ${"-".repeat(8)} ${"-".repeat(9)} ${"-".repeat(7)}`);
		for (const item of report.routes) {
			const marker = item.ok ? " " : "!";
			console.log(
				`${marker}${item.route.padEnd(21)} ${String(item.gzipKb).padStart(8)} ${String(item.budgetGzipKb).padStart(8)} ${String(item.rawKb).padStart(9)} ${String(item.chunks).padStart(7)}`,
			);
		}
		if (report.violations.length > 0) {
			console.error(`\n${report.violations.length} bundle budget violation(s):`);
			for (const violation of report.violations) console.error(`  - ${violation}`);
		} else {
			console.log(`\nClient JS bundle check passed (${report.routes.length} routes within budget).`);
		}
	}

	process.exit(report.ok ? 0 : 1);
}

function isDirectExecution() {
	if (!process.argv[1]) return false;
	try {
		return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(path.resolve(process.argv[1]));
	} catch {
		return import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
	}
}

if (isDirectExecution()) {
	main();
}
