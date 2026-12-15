import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import zlib from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_STANDALONE = path.join(ROOT, ".next", "standalone");
const DEFAULT_TOP_FILES = 30;
const DEFAULT_TOP_PACKAGES = 20;
const BYTES_PER_MB = 1024 * 1024;
const BYTES_PER_KB = 1024;

function toPosixRelative(rootDir, fullPath) {
	return path.relative(rootDir, fullPath).split(path.sep).join("/");
}

function packageNameFromRelative(relativePath) {
	const parts = relativePath.split("/");
	if (parts[0] !== "node_modules" || parts.length < 2) return null;
	if (parts[1].startsWith("@") && parts.length >= 3) {
		return `${parts[1]}/${parts[2]}`;
	}
	return parts[1];
}

function topLevelBucket(relativePath) {
	const slashIndex = relativePath.indexOf("/");
	return slashIndex === -1 ? "(root files)" : relativePath.slice(0, slashIndex);
}

function walkFiles(directory, collected = []) {
	const entries = fs.readdirSync(directory, { withFileTypes: true });
	for (const entry of entries) {
		const fullPath = path.join(directory, entry.name);
		if (entry.isDirectory()) {
			walkFiles(fullPath, collected);
		} else if (entry.isFile()) {
			collected.push(fullPath);
		} else if (entry.isSymbolicLink()) {
			try {
				const stat = fs.statSync(fullPath);
				if (stat.isFile()) collected.push(fullPath);
			} catch {
				// Skip dangling symlinks.
			}
		}
	}
	return collected;
}

function roundMb(bytes) {
	return Math.round((bytes / BYTES_PER_MB) * 100) / 100;
}

function formatMb(bytes) {
	return `${(bytes / BYTES_PER_MB).toFixed(2)} MB`;
}

function formatSize(bytes) {
	if (bytes >= BYTES_PER_MB) return `${(bytes / BYTES_PER_MB).toFixed(2)} MB`;
	return `${(bytes / BYTES_PER_KB).toFixed(1)} kB`;
}

export function auditStandalonePayload(standaloneDir = DEFAULT_STANDALONE, options = {}) {
	const topFilesCount = options.topFiles ?? DEFAULT_TOP_FILES;
	const topPackagesCount = options.topPackages ?? DEFAULT_TOP_PACKAGES;
	const gzipLevel = options.gzipLevel ?? 6;

	if (!fs.existsSync(standaloneDir)) {
		throw new Error(
			`Standalone directory missing: ${standaloneDir}. Run \`bun run build && node scripts/build-server.mjs\` first.`,
		);
	}

	const absoluteFiles = walkFiles(standaloneDir).sort();
	const fileRecords = [];
	const directories = new Map();
	const packages = new Map();

	let totalBytes = 0;
	let totalZipLikeBytes = 0;

	const chunksForTarGzip = [];

	for (const fullPath of absoluteFiles) {
		const relativePath = toPosixRelative(standaloneDir, fullPath);
		const content = fs.readFileSync(fullPath);
		const rawBytes = content.byteLength;
		const gzipBytes = zlib.gzipSync(content, { level: gzipLevel }).byteLength;

		chunksForTarGzip.push(Buffer.from(`${relativePath}\0${rawBytes}\n`));
		chunksForTarGzip.push(content);

		totalBytes += rawBytes;
		totalZipLikeBytes += gzipBytes;

		fileRecords.push({ path: relativePath, bytes: rawBytes, gzipBytes });

		const bucketName = topLevelBucket(relativePath);
		const bucket = directories.get(bucketName) ?? { name: bucketName, files: 0, bytes: 0, gzipBytes: 0 };
		bucket.files += 1;
		bucket.bytes += rawBytes;
		bucket.gzipBytes += gzipBytes;
		directories.set(bucketName, bucket);

		const packageName = packageNameFromRelative(relativePath);
		if (packageName) {
			const packageRecord = packages.get(packageName) ?? { name: packageName, files: 0, bytes: 0, gzipBytes: 0 };
			packageRecord.files += 1;
			packageRecord.bytes += rawBytes;
			packageRecord.gzipBytes += gzipBytes;
			packages.set(packageName, packageRecord);
		}
	}

	const streamGzipBytes = zlib.gzipSync(Buffer.concat(chunksForTarGzip), { level: gzipLevel }).byteLength;

	const topLevel = [...directories.values()]
		.sort((left, right) => right.bytes - left.bytes || left.name.localeCompare(right.name))
		.map((entry) => ({
			...entry,
			mb: roundMb(entry.bytes),
			gzipMb: roundMb(entry.gzipBytes),
			sharePct: totalBytes > 0 ? Math.round((entry.bytes / totalBytes) * 1000) / 10 : 0,
		}));

	const topFiles = [...fileRecords]
		.sort((left, right) => right.bytes - left.bytes || left.path.localeCompare(right.path))
		.slice(0, topFilesCount)
		.map((entry) => ({
			...entry,
			mb: roundMb(entry.bytes),
			gzipMb: roundMb(entry.gzipBytes),
		}));

	const topPackages = [...packages.values()]
		.sort((left, right) => right.bytes - left.bytes || left.name.localeCompare(right.name))
		.slice(0, topPackagesCount)
		.map((entry) => ({
			...entry,
			mb: roundMb(entry.bytes),
			gzipMb: roundMb(entry.gzipBytes),
		}));

	return {
		standaloneDir,
		totalFiles: fileRecords.length,
		totalBytes,
		totalMb: roundMb(totalBytes),
		zipLikeGzipBytes: totalZipLikeBytes,
		zipLikeGzipMb: roundMb(totalZipLikeBytes),
		streamGzipBytes,
		streamGzipMb: roundMb(streamGzipBytes),
		topLevel,
		topFiles,
		topPackages,
	};
}

function parseAuditArgs(args) {
	let standaloneDir = DEFAULT_STANDALONE;
	let topFiles = DEFAULT_TOP_FILES;
	let topPackages = DEFAULT_TOP_PACKAGES;
	let asJson = false;
	for (let index = 0; index < args.length; index += 1) {
		const argument = args[index];
		if (argument === "--standalone") standaloneDir = path.resolve(args[++index] ?? standaloneDir);
		else if (argument === "--top-files") topFiles = Number(args[++index] ?? topFiles);
		else if (argument === "--top-packages") topPackages = Number(args[++index] ?? topPackages);
		else if (argument === "--json") asJson = true;
	}
	return { standaloneDir, topFiles, topPackages, asJson };
}

function printReport(report) {
	console.log(`Standalone payload: ${report.standaloneDir}`);
	console.log(
		`Total: ${formatMb(report.totalBytes)} unpacked | ${formatMb(report.zipLikeGzipBytes)} per-file gzip (.zip equiv) | ${formatMb(report.streamGzipBytes)} solid gzip (.tar.gz equiv) | ${report.totalFiles} files\n`,
	);

	console.log("Top-level breakdown:");
	console.log(
		`${"directory".padEnd(18)} ${"unpacked".padStart(11)} ${"share".padStart(7)} ${"gzip(.zip)".padStart(11)} ${"files".padStart(7)}`,
	);
	console.log(`${"-".repeat(18)} ${"-".repeat(11)} ${"-".repeat(7)} ${"-".repeat(11)} ${"-".repeat(7)}`);
	for (const entry of report.topLevel) {
		console.log(
			`${entry.name.padEnd(18)} ${formatMb(entry.bytes).padStart(11)} ${`${entry.sharePct.toFixed(1)}%`.padStart(7)} ${formatMb(entry.gzipBytes).padStart(11)} ${String(entry.files).padStart(7)}`,
		);
	}

	console.log(`\nTop ${report.topPackages.length} node_modules packages:`);
	console.log(`${"package".padEnd(36)} ${"unpacked".padStart(11)} ${"gzip(.zip)".padStart(11)} ${"files".padStart(7)}`);
	console.log(`${"-".repeat(36)} ${"-".repeat(11)} ${"-".repeat(11)} ${"-".repeat(7)}`);
	for (const entry of report.topPackages) {
		console.log(
			`${entry.name.padEnd(36)} ${formatMb(entry.bytes).padStart(11)} ${formatMb(entry.gzipBytes).padStart(11)} ${String(entry.files).padStart(7)}`,
		);
	}

	console.log(`\nTop ${report.topFiles.length} largest files:`);
	console.log(`${"unpacked".padStart(11)} ${"gzip".padStart(11)}  path`);
	console.log(`${"-".repeat(11)} ${"-".repeat(11)}  ${"-".repeat(48)}`);
	for (const entry of report.topFiles) {
		console.log(`${formatSize(entry.bytes).padStart(11)} ${formatSize(entry.gzipBytes).padStart(11)}  ${entry.path}`);
	}
}

function main() {
	const options = parseAuditArgs(process.argv.slice(2));
	const report = auditStandalonePayload(options.standaloneDir, options);
	if (options.asJson) {
		console.log(JSON.stringify(report, null, 2));
	} else {
		printReport(report);
	}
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
