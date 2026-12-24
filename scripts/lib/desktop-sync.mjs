import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const WORK_DIR = ".lanna-sync";
const STAMP = "local-install.json";
const FILE_HASHES_FILE = ".file-hashes.json";

const PACKAGING_INPUTS = [
	"electron-builder.yml",
	"scripts/after-pack.cjs",
	"build/icon.ico",
	"build/icon.png",
	"docs/compaction-accounting.md",
	"node_modules/electron/package.json",
	"node_modules/electron-updater/package.json",
	"node_modules/builder-util-runtime/package.json",
];

const NEXT_ROOT_MANIFESTS = [
	"app-path-routes-manifest.json",
	"build-manifest.json",
	"BUILD_ID",
	"package.json",
	"prerender-manifest.json",
	"required-server-files.json",
	"routes-manifest.json",
];

const DEAD_PER_ROUTE_APP_MANIFESTS = new Set([
	"app-paths-manifest.json",
	"build-manifest.json",
	"server-reference-manifest.json",
	"next-font-manifest.json",
	"route_client-reference-manifest.js",
]);

const STANDALONE_SHARED_DIRS = ["node_modules", "curriculum", "public", "src", "scripts", ".claude"];
const ASSET_SHARED_DIRS = new Set(["public", "src", "scripts", ".claude"]);
const STANDALONE_SHARED_FILES = ["package.json", "server.js"];
const FORBIDDEN_SECRET_NAMES = ["data", "auth.json", ".env", ".env.local"];
const SUBSCRIPTION_SECRET_PATTERN = /^(chatgpt|github-copilot|xai)-credentials\.json/;

const hash = (data) => createHash("sha1").update(data).digest("hex");

function readJsonSafe(filePath) {
	try {
		return JSON.parse(fs.readFileSync(filePath, "utf8"));
	} catch {
		return null;
	}
}

function collectFilesSync(targetPath, out = []) {
	if (!fs.existsSync(targetPath)) return out;
	const stat = fs.lstatSync(targetPath);
	if (stat.isFile()) {
		out.push(targetPath);
		return out;
	}
	if (!stat.isDirectory()) return out;
	for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
		const fullPath = path.join(targetPath, entry.name);
		if (entry.isDirectory()) collectFilesSync(fullPath, out);
		else if (entry.isFile()) out.push(fullPath);
	}
	return out;
}

function hashPaths(root, relativePaths, extraText = "") {
	const sum = createHash("sha1");
	if (extraText) sum.update(extraText).update("\0");
	const files = [];
	for (const relativePath of relativePaths) collectFilesSync(path.join(root, relativePath), files);
	files.sort();
	for (const fullPath of files) {
		const relative = path.relative(root, fullPath).split(path.sep).join("/");
		sum.update(relative).update("\0").update(fs.readFileSync(fullPath)).update("\0");
	}
	return sum.digest("hex");
}

export async function treeHashes(root) {
	const entries = [];
	const walk = async (directory) => {
		const dirents = await fs.promises.readdir(path.join(root, directory), { withFileTypes: true });
		const subdirs = [];
		for (const entry of dirents) {
			const relative = directory ? `${directory}/${entry.name}` : entry.name;
			const full = path.join(root, relative);
			if (entry.isDirectory()) {
				subdirs.push(walk(relative));
			} else if (entry.isFile()) {
				entries.push({ relative, full });
			} else if (entry.isSymbolicLink()) {
				const stat = await fs.promises.stat(full);
				if (stat.isDirectory()) subdirs.push(walk(relative));
				else entries.push({ relative, full });
			}
		}
		if (subdirs.length > 0) await Promise.all(subdirs);
	};
	await walk("");

	const files = new Map();
	let cursor = 0;
	const workerCount = Math.min(32, entries.length);
	const worker = async () => {
		while (cursor < entries.length) {
			const item = entries[cursor++];
			files.set(item.relative, hash(await fs.promises.readFile(item.full)));
		}
	};
	await Promise.all(Array.from({ length: workerCount }, worker));
	return files;
}

export function planSync(built, installed) {
	return {
		write: [...built].filter(([file, sum]) => installed.get(file) !== sum).map(([file]) => file),
		remove: [...installed.keys()].filter((file) => !built.has(file)),
	};
}

export function packagingStamp(root) {
	const { version, main, name } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
	const sum = createHash("sha1").update(JSON.stringify({ version, main, name }));
	for (const file of PACKAGING_INPUTS) sum.update(file).update(fs.readFileSync(path.join(root, file)));
	return sum.digest("hex");
}

export function depsStamp(root) {
	const pkg = readJsonSafe(path.join(root, "package.json")) ?? {};
	const extra = JSON.stringify({
		version: pkg.version ?? "",
		type: pkg.type ?? "",
		main: pkg.main ?? "",
		sideEffects: pkg.sideEffects ?? null,
		dependencies: pkg.dependencies ?? {},
		devDependencies: pkg.devDependencies ?? {},
	});
	return hashPaths(
		root,
		["package-lock.json", "bun.lock", "next.config.ts", path.join("scripts", "standalone-payload.mjs"), "curriculum"],
		extra,
	);
}

export function assetsStamp(root) {
	return hashPaths(root, [
		"public",
		path.join("src", "agent", "prompts"),
		path.join("scripts", "spotify_helper.py"),
		path.join(".claude", "skills", "slovak-language", "references"),
	]);
}

export function readStamp(resources) {
	const parsed = readJsonSafe(path.join(resources, STAMP));
	if (!parsed || typeof parsed !== "object" || typeof parsed.packaging !== "string") return null;
	return {
		packaging: parsed.packaging,
		deps: typeof parsed.deps === "string" ? parsed.deps : null,
		assets: typeof parsed.assets === "string" ? parsed.assets : null,
	};
}

export function writeStamp(resources, stamp) {
	const payload = typeof stamp === "string" ? { packaging: stamp } : stamp;
	fs.writeFileSync(path.join(resources, STAMP), JSON.stringify(payload));
}

export function fullInstallReason({ root, resources, exe }) {
	if (!fs.existsSync(exe)) return "Lanna is not installed yet";
	if (fs.existsSync(path.join(resources, WORK_DIR))) return "the last quick install did not finish";
	const stampFile = path.join(resources, STAMP);
	if (!fs.existsSync(stampFile)) return "the installed copy did not come from this command";
	const installed = readStamp(resources);
	if (!installed) return "the installed copy's record cannot be read";
	return installed.packaging === packagingStamp(root)
		? null
		: "Electron, the version, the icon or the packaging setup changed";
}

export function stageSync(changes, resources) {
	const work = path.join(resources, WORK_DIR);
	fs.mkdirSync(work, { recursive: true });
	for (const { target, source } of changes) {
		if (!source) continue;
		const staged = path.join(work, "new", target);
		fs.mkdirSync(path.dirname(staged), { recursive: true });
		fs.copyFileSync(source, staged);
	}
}

export function discardStaged(resources) {
	fs.rmSync(path.join(resources, WORK_DIR), { recursive: true, force: true });
}

export function applySync(changes, resources) {
	const work = path.join(resources, WORK_DIR);
	const done = [];
	const move = (from, to) => {
		fs.mkdirSync(path.dirname(to), { recursive: true });
		fs.renameSync(from, to);
		done.push([from, to]);
	};
	const undo = () => {
		for (const [from, to] of done.reverse()) fs.renameSync(to, from);
		fs.rmSync(work, { recursive: true, force: true });
	};
	try {
		for (const { target, source } of changes) {
			const live = path.join(resources, target);
			if (fs.existsSync(live)) move(live, path.join(work, "old", target));
			if (source) move(path.join(work, "new", target), live);
		}
	} catch (error) {
		undo();
		throw error;
	}
	return { finish: () => fs.rmSync(work, { recursive: true, force: true }) };
}

export function pickNextSlot(currentSlot) {
	return currentSlot === "a" ? "b" : "a";
}

export function removeEntryNoFollow(entryPath) {
	let stat;
	try {
		stat = fs.lstatSync(entryPath);
	} catch (error) {
		if (error && error.code === "ENOENT") return;
		throw error;
	}
	if (stat.isSymbolicLink()) {
		try {
			fs.unlinkSync(entryPath);
		} catch {
			fs.rmdirSync(entryPath);
		}
		return;
	}
	if (stat.isDirectory()) {
		for (const child of fs.readdirSync(entryPath)) {
			removeEntryNoFollow(path.join(entryPath, child));
		}
		fs.rmdirSync(entryPath);
		return;
	}
	fs.unlinkSync(entryPath);
}

export function clearSlots(resources) {
	const slotsDir = path.join(resources, "server", "slots");
	if (fs.existsSync(slotsDir)) removeEntryNoFollow(slotsDir);
}

export function assertNoSecrets(payloadDir) {
	if (!fs.existsSync(payloadDir)) return;
	for (const name of fs.readdirSync(payloadDir)) {
		if (FORBIDDEN_SECRET_NAMES.includes(name) || SUBSCRIPTION_SECRET_PATTERN.test(name)) {
			throw new Error(`REFUSING to deploy payload containing secret or local data: ${name}`);
		}
	}
}

function ensureDirJunction(linkPath, targetDir) {
	const resolvedTarget = path.resolve(targetDir);
	try {
		const stat = fs.lstatSync(linkPath);
		if (stat.isSymbolicLink()) {
			const current = path.resolve(path.dirname(linkPath), fs.readlinkSync(linkPath));
			if (current.toLowerCase() === resolvedTarget.toLowerCase()) return;
		}
		removeEntryNoFollow(linkPath);
	} catch (error) {
		if (!error || error.code !== "ENOENT") throw error;
	}
	fs.mkdirSync(path.dirname(linkPath), { recursive: true });
	fs.symlinkSync(resolvedTarget, linkPath, process.platform === "win32" ? "junction" : "dir");
}

function hardlinkOrCopyFile(sourcePath, destPath) {
	fs.mkdirSync(path.dirname(destPath), { recursive: true });
	if (fs.existsSync(destPath)) {
		try {
			const srcStat = fs.statSync(sourcePath);
			const dstStat = fs.statSync(destPath);
			if (srcStat.ino && dstStat.ino && srcStat.dev === dstStat.dev && srcStat.ino === dstStat.ino) return;
		} catch {}
		removeEntryNoFollow(destPath);
	}
	try {
		fs.linkSync(sourcePath, destPath);
	} catch {
		fs.copyFileSync(sourcePath, destPath);
	}
}

function shouldSkipNextFile(relativePath) {
	if (relativePath.endsWith(".nft.json") || relativePath.endsWith(".map")) return true;
	if (relativePath.startsWith("server/app/")) {
		const segments = relativePath.split("/");
		if (segments.length >= 4 && DEAD_PER_ROUTE_APP_MANIFESTS.has(segments[segments.length - 1])) return true;
	}
	return false;
}

function listNextFiles(rootDir, currentDir, collected) {
	if (!fs.existsSync(currentDir)) return;
	for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
		const fullPath = path.join(currentDir, entry.name);
		if (entry.isDirectory()) {
			listNextFiles(rootDir, fullPath, collected);
		} else if (entry.isFile()) {
			const relativePath = path.relative(rootDir, fullPath).split(path.sep).join("/");
			if (!shouldSkipNextFile(relativePath)) collected.set(relativePath, fullPath);
		}
	}
}

function pruneStaleFiles(destDir, validRelPaths, skipTopLevel) {
	let removed = 0;
	function walk(currentDir) {
		if (!fs.existsSync(currentDir)) return;
		for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
			const fullPath = path.join(currentDir, entry.name);
			const relativePath = path.relative(destDir, fullPath).split(path.sep).join("/");
			if (currentDir === destDir && skipTopLevel.has(entry.name)) continue;
			if (entry.isSymbolicLink()) continue;
			if (entry.isDirectory()) {
				walk(fullPath);
				try {
					if (fs.readdirSync(fullPath).length === 0) fs.rmdirSync(fullPath);
				} catch {}
			} else if (entry.isFile() && !validRelPaths.has(relativePath)) {
				fs.unlinkSync(fullPath);
				removed += 1;
			}
		}
	}
	walk(destDir);
	return removed;
}

function syncAssetsIntoSlot(repoRoot, destSlotDir) {
	const items = [
		{ from: path.join(repoRoot, "public"), to: path.join(destSlotDir, "public"), isDir: true },
		{
			from: path.join(repoRoot, "src", "agent", "prompts"),
			to: path.join(destSlotDir, "src", "agent", "prompts"),
			isDir: true,
		},
		{
			from: path.join(repoRoot, "scripts", "spotify_helper.py"),
			to: path.join(destSlotDir, "scripts", "spotify_helper.py"),
			isDir: false,
		},
		{
			from: path.join(repoRoot, ".claude", "skills", "slovak-language", "references"),
			to: path.join(destSlotDir, ".claude", "skills", "slovak-language", "references"),
			isDir: true,
		},
	];
	for (const item of items) {
		if (!fs.existsSync(item.from)) continue;
		const topName = path.relative(destSlotDir, item.to).split(path.sep)[0];
		const topPath = path.join(destSlotDir, topName);
		try {
			if (fs.lstatSync(topPath).isSymbolicLink()) removeEntryNoFollow(topPath);
		} catch {}
		removeEntryNoFollow(item.to);
		fs.mkdirSync(path.dirname(item.to), { recursive: true });
		if (item.isDir) fs.cpSync(item.from, item.to, { recursive: true });
		else fs.copyFileSync(item.from, item.to);
	}
}

function syncExternalModuleLinks(srcNextDir, standaloneDir, destNextDir) {
	const srcNodeModules = path.join(srcNextDir, "node_modules");
	const destNodeModules = path.join(destNextDir, "node_modules");
	if (!fs.existsSync(srcNodeModules)) {
		const standaloneNextNodeModules = path.join(standaloneDir, ".next", "node_modules");
		if (fs.existsSync(standaloneNextNodeModules)) ensureDirJunction(destNodeModules, standaloneNextNodeModules);
		return;
	}
	removeEntryNoFollow(destNodeModules);
	fs.mkdirSync(destNodeModules, { recursive: true });
	const walk = (currentDir, relPrefix) => {
		for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
			const fullPath = path.join(currentDir, entry.name);
			const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
			if (entry.isSymbolicLink()) {
				const pkgName = relPath.replace(/-[0-9a-f]{16}$/i, "");
				const standalonePkg = path.join(standaloneDir, "node_modules", ...pkgName.split("/"));
				if (fs.existsSync(standalonePkg)) {
					ensureDirJunction(path.join(destNodeModules, ...relPath.split("/")), standalonePkg);
				}
			} else if (entry.isDirectory() && entry.name.startsWith("@")) {
				walk(fullPath, relPath);
			}
		}
	};
	walk(srcNodeModules, "");
}

export async function syncNextSlot({
	repoRoot,
	srcNextDir,
	standaloneDir,
	destSlotDir,
	prevSlotDir = null,
	assetsChanged = false,
}) {
	fs.mkdirSync(destSlotDir, { recursive: true });
	for (const dirName of STANDALONE_SHARED_DIRS) {
		const target = path.join(standaloneDir, dirName);
		if (!fs.existsSync(target)) continue;
		if (assetsChanged && ASSET_SHARED_DIRS.has(dirName)) continue;
		ensureDirJunction(path.join(destSlotDir, dirName), target);
	}
	if (assetsChanged) syncAssetsIntoSlot(repoRoot, destSlotDir);
	for (const fileName of STANDALONE_SHARED_FILES) {
		const target = path.join(standaloneDir, fileName);
		if (fs.existsSync(target)) {
			const destination = path.join(destSlotDir, fileName);
			removeEntryNoFollow(destination);
			fs.copyFileSync(target, destination);
		}
	}

	const destNextDir = path.join(destSlotDir, ".next");
	fs.mkdirSync(destNextDir, { recursive: true });
	syncExternalModuleLinks(srcNextDir, standaloneDir, destNextDir);

	const canReusePrev =
		prevSlotDir && path.resolve(prevSlotDir).toLowerCase() !== path.resolve(destSlotDir).toLowerCase();
	const prevHashes = canReusePrev ? (readJsonSafe(path.join(prevSlotDir, FILE_HASHES_FILE)) ?? {}) : {};
	const destHashes = readJsonSafe(path.join(destSlotDir, FILE_HASHES_FILE)) ?? {};
	const nextHashes = {};

	const sourceFiles = new Map();
	for (const manifestName of NEXT_ROOT_MANIFESTS) {
		const candidate = path.join(srcNextDir, manifestName);
		if (fs.existsSync(candidate)) sourceFiles.set(manifestName, candidate);
	}
	for (const subDir of ["server", "static"]) {
		listNextFiles(srcNextDir, path.join(srcNextDir, subDir), sourceFiles);
	}

	const stats = { total: sourceFiles.size, copied: 0, linkedFromPrev: 0, unchangedInDest: 0, pruned: 0 };
	stats.pruned = pruneStaleFiles(destNextDir, sourceFiles, new Set(["node_modules"]));

	const createdDirs = new Set();
	const ensureParent = (filePath) => {
		const dir = path.dirname(filePath);
		if (createdDirs.has(dir)) return;
		fs.mkdirSync(dir, { recursive: true });
		createdDirs.add(dir);
	};

	const entries = [...sourceFiles.entries()];
	let cursor = 0;
	const workerCount = Math.min(32, entries.length);
	const worker = async () => {
		while (cursor < entries.length) {
			const [relativePath, srcFile] = entries[cursor++];
			const destFile = path.join(destNextDir, relativePath);
			const buffer = await fs.promises.readFile(srcFile);
			const sum = hash(buffer);
			nextHashes[relativePath] = sum;

			if (destHashes[relativePath] === sum && fs.existsSync(destFile)) {
				stats.unchangedInDest += 1;
				continue;
			}
			const prevFile = canReusePrev ? path.join(prevSlotDir, ".next", relativePath) : null;
			if (prevFile && prevHashes[relativePath] === sum && fs.existsSync(prevFile)) {
				hardlinkOrCopyFile(prevFile, destFile);
				stats.linkedFromPrev += 1;
				continue;
			}
			removeEntryNoFollow(destFile);
			ensureParent(destFile);
			await fs.promises.writeFile(destFile, buffer);
			stats.copied += 1;
		}
	};
	await Promise.all(Array.from({ length: workerCount }, worker));

	const hashPath = path.join(destSlotDir, FILE_HASHES_FILE);
	const tmpHashPath = `${hashPath}.${process.pid}.${Date.now()}.tmp`;
	fs.writeFileSync(tmpHashPath, `${JSON.stringify(nextHashes)}\n`, "utf8");
	fs.renameSync(tmpHashPath, hashPath);

	assertNoSecrets(destSlotDir);
	return stats;
}
