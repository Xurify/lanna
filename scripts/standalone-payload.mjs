import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";

export const KEEP_AT_ROOT = new Set([
	"server.js",
	"package.json",
	".next",
	"node_modules",
	"public",
	"curriculum",
	"src",
	"scripts",
	"skills",
	".claude",
]);

const UNUSED_SERVER_PACKAGES = [
	"@shikijs",
	"shiki",
	"oniguruma-to-es",
	"oniguruma-parser",
	"hast-util-to-html",
	"property-information",
	"sharp",
	"@img",
	"electron",
];

const NEXT_DEV_ONLY_FILES = [
	"hot-reloader-turbopack.js",
	"hot-reloader-webpack.js",
	"hot-reloader-rspack.js",
	"on-demand-entry-handler.js",
	"turbopack-utils.js",
	"next-dev-server.js",
	"middleware-webpack.js",
	"middleware-turbopack.js",
	"hot-middleware.js",
	"dev-validation-worker.js",
	"dev-validation-worker-pool.js",
	"use-cache-probe-worker.js",
	"use-cache-probe-pool.js",
	"static-paths-worker.js",
	path.join("browser-logs", "receive-logs.js"),
];

const NEXT_BUILD_ONLY_PATHS = [
	path.join("dist", "server", "capsize-font-metrics.json"),
	path.join("dist", "server", "font-utils.js"),
	path.join("dist", "server", "typescript"),
	path.join("dist", "build", "webpack"),
	path.join("dist", "build", "webpack-build"),
	path.join("dist", "build", "templates"),
	path.join("dist", "build", "index.js"),
	path.join("dist", "build", "webpack-config.js"),
	path.join("dist", "build", "polyfills"),
	path.join("dist", "build", "babel"),
	path.join("dist", "build", "analysis"),
	path.join("dist", "build", "analyze"),
	path.join("dist", "build", "entries.js"),
	path.join("dist", "build", "create-compiler-aliases.js"),
	path.join("dist", "build", "jest"),
	path.join("dist", "build", "turbopack-build"),
	path.join("dist", "build", "turborepo-access-trace"),
	path.join("dist", "build", "validate-app-paths.js"),
	path.join("dist", "build", "collect-build-traces.js"),
	path.join("dist", "build", "nft.js"),
	path.join("dist", "compiled", "tar"),
	path.join("dist", "compiled", "@mswjs"),
	path.join("dist", "export"),
];

const PACKAGE_PRUNE_PATHS = [
	path.join("@google", "genai", "dist", "node", "index.cjs"),
	path.join("bignumber.js", "doc"),
	path.join("bignumber.js", "bignumber.mjs"),
	path.join("pdfjs-dist", "legacy", "web"),
	path.join("pdfjs-dist", "legacy", "image_decoders"),
	path.join("pdfjs-dist", "types"),
	path.join("pdfjs-dist", "web"),
	path.join("pdfjs-dist", "build"),
];

const NON_RUNTIME_FILE_PATTERNS = [
	/\.map$/i,
	/\.d\.[cm]?ts$/i,
	/\.cdx\.json$/i,
	/\.sbom\.json$/i,
	/\.(md|markdown)$/i,
	/^(README|CHANGELOG|HISTORY|AUTHORS)(\.|$)/i,
];

const BUILD_ONLY_CURRICULUM_FILES = [
	path.join("slovak", "ud-verb-forms.json"),
	path.join("slovak", "seed-source.json"),
];

export function curateStandalone(standalone) {
	const removed = [];
	for (const name of fs.readdirSync(standalone)) {
		if (KEEP_AT_ROOT.has(name)) continue;
		fs.rmSync(path.join(standalone, name), { recursive: true, force: true });
		removed.push(name);
	}
	return removed;
}

function removeIfExists(targetPath) {
	if (!fs.existsSync(targetPath)) return 0;
	const stat = fs.lstatSync(targetPath);
	let freedBytes = 0;
	if (stat.isDirectory()) {
		freedBytes = directorySize(targetPath);
	} else {
		freedBytes = stat.size;
	}
	fs.rmSync(targetPath, { recursive: true, force: true });
	return freedBytes;
}

function directorySize(directory) {
	let total = 0;
	for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
		const fullPath = path.join(directory, entry.name);
		if (entry.isDirectory()) total += directorySize(fullPath);
		else if (entry.isFile()) total += fs.statSync(fullPath).size;
	}
	return total;
}

function removeEmptyDirectories(directory) {
	if (!fs.existsSync(directory)) return;
	for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
		if (!entry.isDirectory()) continue;
		const fullPath = path.join(directory, entry.name);
		removeEmptyDirectories(fullPath);
		if (fs.readdirSync(fullPath).length === 0) {
			fs.rmdirSync(fullPath);
		}
	}
}

function keepOnlySubtree(rootDir, allowedRelativePaths) {
	if (!fs.existsSync(rootDir)) return 0;
	const normalizedAllowed = allowedRelativePaths.map((item) => item.split(path.sep).join("/"));
	let freedBytes = 0;

	function walk(currentDir) {
		for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
			const fullPath = path.join(currentDir, entry.name);
			const relativePath = path.relative(rootDir, fullPath).split(path.sep).join("/");
			const isAllowedExact = normalizedAllowed.some(
				(allowed) => relativePath === allowed || relativePath.startsWith(`${allowed}/`),
			);
			if (isAllowedExact) continue;

			const isAncestorOfAllowed = normalizedAllowed.some((allowed) => allowed.startsWith(`${relativePath}/`));
			if (entry.isDirectory() && isAncestorOfAllowed) {
				walk(fullPath);
				continue;
			}
			freedBytes += removeIfExists(fullPath);
		}
	}

	walk(rootDir);
	removeEmptyDirectories(rootDir);
	return freedBytes;
}

const DEAD_PER_ROUTE_APP_MANIFESTS = new Set([
	"app-paths-manifest.json",
	"build-manifest.json",
	"server-reference-manifest.json",
	"next-font-manifest.json",
	"route_client-reference-manifest.js",
]);

function pruneNextBuildArtifacts(standalone) {
	let freedBytes = 0;
	const serverDir = path.join(standalone, ".next", "server");
	if (!fs.existsSync(serverDir)) return 0;
	const appDir = path.join(serverDir, "app");

	function walk(currentDir) {
		for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
			const fullPath = path.join(currentDir, entry.name);
			if (entry.isDirectory()) {
				walk(fullPath);
			} else if (entry.isFile()) {
				const isNestedAppRouteManifest =
					currentDir !== appDir &&
					currentDir.startsWith(`${appDir}${path.sep}`) &&
					DEAD_PER_ROUTE_APP_MANIFESTS.has(entry.name);
				if (entry.name.endsWith(".nft.json") || entry.name.endsWith(".map") || isNestedAppRouteManifest) {
					freedBytes += removeIfExists(fullPath);
				}
			}
		}
	}

	walk(serverDir);
	return freedBytes;
}

function stripSourceMapComment(content) {
	return content.replace(/\r?\n?\/\/# sourceMappingURL=.*$/m, "");
}

function prunePdfjsDist(nodeModulesDir) {
	const pdfjsDir = path.join(nodeModulesDir, "pdfjs-dist");
	if (!fs.existsSync(pdfjsDir)) return 0;
	let freedBytes = 0;

	const legacyBuildDir = path.join(pdfjsDir, "legacy", "build");
	if (fs.existsSync(legacyBuildDir)) {
		for (const [targetName, minifiedName] of [
			["pdf.mjs", "pdf.min.mjs"],
			["pdf.worker.mjs", "pdf.worker.min.mjs"],
		]) {
			const targetPath = path.join(legacyBuildDir, targetName);
			const minifiedPath = path.join(legacyBuildDir, minifiedName);
			if (fs.existsSync(minifiedPath)) {
				const beforeBytes = fs.existsSync(targetPath) ? fs.statSync(targetPath).size : 0;
				const minifiedContent = stripSourceMapComment(fs.readFileSync(minifiedPath, "utf8"));
				fs.writeFileSync(targetPath, minifiedContent, "utf8");
				const afterBytes = Buffer.byteLength(minifiedContent, "utf8");
				freedBytes += Math.max(0, beforeBytes - afterBytes);
				freedBytes += removeIfExists(minifiedPath);
			}
		}

		for (const entry of fs.readdirSync(legacyBuildDir)) {
			if (entry === "pdf.mjs" || entry === "pdf.worker.mjs") continue;
			freedBytes += removeIfExists(path.join(legacyBuildDir, entry));
		}
	}

	return freedBytes;
}

function pruneNodeModules(standalone) {
	const nodeModulesDir = path.join(standalone, "node_modules");
	if (!fs.existsSync(nodeModulesDir)) return 0;
	let freedBytes = 0;

	for (const packageName of UNUSED_SERVER_PACKAGES) {
		freedBytes += removeIfExists(path.join(nodeModulesDir, packageName));
	}

	const nextDir = path.join(nodeModulesDir, "next");
	if (fs.existsSync(nextDir)) {
		for (const relativePath of NEXT_BUILD_ONLY_PATHS) {
			freedBytes += removeIfExists(path.join(nextDir, relativePath));
		}
		for (const devFile of NEXT_DEV_ONLY_FILES) {
			freedBytes += removeIfExists(path.join(nextDir, "dist", "server", "dev", devFile));
		}
	}

	for (const relativePath of PACKAGE_PRUNE_PATHS) {
		freedBytes += removeIfExists(path.join(nodeModulesDir, relativePath));
	}

	freedBytes += prunePdfjsDist(nodeModulesDir);

	const anthropicToolsetDir = path.join(nodeModulesDir, "@anthropic-ai", "sdk", "tools", "agent-toolset");
	if (fs.existsSync(anthropicToolsetDir)) {
		for (const entry of fs.readdirSync(anthropicToolsetDir)) {
			if (!entry.endsWith(".js")) continue;
			const esmSibling = path.join(anthropicToolsetDir, entry.replace(/\.js$/, ".mjs"));
			if (fs.existsSync(esmSibling)) {
				freedBytes += removeIfExists(path.join(anthropicToolsetDir, entry));
			}
		}
	}

	function walkNodeModules(currentDir) {
		for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
			const fullPath = path.join(currentDir, entry.name);
			if (entry.isDirectory()) {
				walkNodeModules(fullPath);
			} else if (entry.isFile()) {
				if (NON_RUNTIME_FILE_PATTERNS.some((pattern) => pattern.test(entry.name))) {
					freedBytes += removeIfExists(fullPath);
				}
			}
		}
	}

	walkNodeModules(nodeModulesDir);
	removeEmptyDirectories(nodeModulesDir);
	return freedBytes;
}

function compactLexiconForStandalone(parsed) {
	const words = Array.isArray(parsed.words) ? parsed.words : [];
	return {
		...parsed,
		words: words.map((entry) => {
			const examples = Array.isArray(entry.examples)
				? entry.examples
						.filter((example) => !example.rejected)
						.map((example) => {
							const text = example.text ?? example.sk ?? "";
							const { tatoebaId: _unusedTatoebaId, cloze, ...rest } = example;
							if (
								cloze &&
								typeof cloze.at === "number" &&
								typeof cloze.answer === "string" &&
								text.slice(cloze.at, cloze.at + cloze.answer.length) === cloze.answer
							) {
								return { ...rest, c: [cloze.at, cloze.answer.length] };
							}
							return cloze ? { ...rest, cloze } : rest;
						})
				: [];
			const compacted = { ...entry, examples };
			if (Array.isArray(compacted.related) && compacted.related.length === 0) {
				delete compacted.related;
			}
			return compacted;
		}),
	};
}

function compactWikiAudioForStandalone(parsed) {
	if (!parsed || typeof parsed !== "object" || !parsed.clips || typeof parsed.clips !== "object") {
		return parsed;
	}
	const examples = {};
	const lemmas = {};
	for (const [text, clip] of Object.entries(parsed.clips)) {
		if (!clip || typeof clip !== "object") continue;
		if (clip.kind === "example") examples[text] = clip.hash;
		else if (clip.kind === "lemma") lemmas[text] = clip.hash;
	}
	return { base: parsed.base, e: examples, l: lemmas };
}

function compressBrotliMax(buffer, cacheDir) {
	const cached = cacheDir && path.join(cacheDir, `${createHash("sha256").update(buffer).digest("hex")}.br`);
	if (cached && fs.existsSync(cached)) return fs.readFileSync(cached);
	const compressed = zlib.brotliCompressSync(buffer, {
		params: { [zlib.constants.BROTLI_PARAM_QUALITY]: zlib.constants.BROTLI_MAX_QUALITY },
	});
	if (cached) {
		fs.mkdirSync(cacheDir, { recursive: true });
		fs.writeFileSync(`${cached}.tmp`, compressed);
		fs.renameSync(`${cached}.tmp`, cached);
	}
	return compressed;
}

function minifyJsonTree(directory) {
	let freedBytes = 0;
	for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
		const fullPath = path.join(directory, entry.name);
		if (entry.isDirectory()) {
			freedBytes += minifyJsonTree(fullPath);
		} else if (entry.isFile() && entry.name.endsWith(".json") && entry.name !== "lexicon-freq.json") {
			const originalBuffer = fs.readFileSync(fullPath);
			const minifiedBuffer = Buffer.from(JSON.stringify(JSON.parse(originalBuffer.toString("utf8"))), "utf8");
			if (minifiedBuffer.byteLength < originalBuffer.byteLength) {
				fs.writeFileSync(fullPath, minifiedBuffer);
				freedBytes += originalBuffer.byteLength - minifiedBuffer.byteLength;
			}
		}
	}
	return freedBytes;
}

export function compressStandaloneCurriculum(standalone, { cacheDir } = {}) {
	const curriculumDir = path.join(standalone, "curriculum");
	if (!fs.existsSync(curriculumDir)) {
		return { freedBytes: 0, lexiconUnpackedBytes: new Map(), lexiconPayloads: new Map() };
	}

	let freedBytes = 0;
	const lexiconUnpackedBytes = new Map();
	const lexiconPayloads = new Map();

	for (const relativeFile of BUILD_ONLY_CURRICULUM_FILES) {
		freedBytes += removeIfExists(path.join(curriculumDir, relativeFile));
	}

	for (const profileEntry of fs.readdirSync(curriculumDir, { withFileTypes: true })) {
		if (!profileEntry.isDirectory()) continue;
		const profileDir = path.join(curriculumDir, profileEntry.name);

		const lexiconPath = path.join(profileDir, "lexicon.json");
		if (fs.existsSync(lexiconPath)) {
			const beforeBytes = fs.statSync(lexiconPath).size;
			const parsed = JSON.parse(fs.readFileSync(lexiconPath, "utf8"));
			const compactedBuffer = Buffer.from(JSON.stringify(compactLexiconForStandalone(parsed)), "utf8");
			const compressed = compressBrotliMax(compactedBuffer, cacheDir);
			fs.writeFileSync(`${lexiconPath}.br`, compressed);
			fs.rmSync(lexiconPath, { force: true });
			lexiconUnpackedBytes.set(profileEntry.name, compactedBuffer.byteLength);
			lexiconPayloads.set(profileEntry.name, compactedBuffer);
			freedBytes += Math.max(0, beforeBytes - compressed.byteLength);
		}

		const wikiAudioPath = path.join(profileDir, "wiki-audio.json");
		if (fs.existsSync(wikiAudioPath)) {
			const beforeBytes = fs.statSync(wikiAudioPath).size;
			const parsed = JSON.parse(fs.readFileSync(wikiAudioPath, "utf8"));
			const compactedBuffer = Buffer.from(JSON.stringify(compactWikiAudioForStandalone(parsed)), "utf8");
			const compressed = compressBrotliMax(compactedBuffer, cacheDir);
			fs.writeFileSync(`${wikiAudioPath}.br`, compressed);
			fs.rmSync(wikiAudioPath, { force: true });
			freedBytes += Math.max(0, beforeBytes - compressed.byteLength);
		}
	}

	freedBytes += minifyJsonTree(curriculumDir);

	return { freedBytes, lexiconUnpackedBytes, lexiconPayloads };
}

// Turbopack links each external package into .next/node_modules as
// `<name>-<hash>` -> ../../node_modules/<name>, even for packages the trace
// excludes (shiki). A link to nothing makes electron-builder's 7za exit 1.
export function removeDanglingLinks(directory) {
	const removed = [];
	if (!fs.existsSync(directory)) return removed;
	for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
		const fullPath = path.join(directory, entry.name);
		if (entry.isSymbolicLink()) {
			if (!fs.existsSync(fullPath)) {
				fs.rmSync(fullPath, { force: true });
				removed.push(fullPath);
			}
		} else if (entry.isDirectory()) {
			removed.push(...removeDanglingLinks(fullPath));
		}
	}
	return removed;
}

export function pruneStandalonePayload(standalone) {
	const nextBuildFreed = pruneNextBuildArtifacts(standalone);
	const nodeModulesFreed = pruneNodeModules(standalone);
	const srcFreed = keepOnlySubtree(path.join(standalone, "src"), [path.join("agent", "prompts")]);
	const scriptsFreed = keepOnlySubtree(path.join(standalone, "scripts"), ["spotify_helper.py"]);
	const claudeFreed = keepOnlySubtree(path.join(standalone, ".claude"), [
		path.join("skills", "slovak-language", "references"),
	]);
	const skillsFreed = removeIfExists(path.join(standalone, "skills"));
	const danglingLinks = removeDanglingLinks(standalone);

	return {
		danglingLinks,
		nextBuildFreed,
		nodeModulesFreed,
		srcFreed,
		scriptsFreed,
		claudeFreed,
		skillsFreed,
		totalFreed: nextBuildFreed + nodeModulesFreed + srcFreed + scriptsFreed + claudeFreed + skillsFreed,
	};
}
