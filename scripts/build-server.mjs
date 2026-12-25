import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { compressStandaloneCurriculum, curateStandalone, pruneStandalonePayload } from "./standalone-payload.mjs";

const NEXT = path.join(import.meta.dirname, "..", ".next");
const PUBLIC = path.join(NEXT, "..", "public");
const SERVER = path.join(NEXT, "standalone");
const CACHE = path.join(NEXT, "cache", "lanna-brotli");
const PRIVATE = /^(data|auth\.json|\.env.*|(chatgpt|github-copilot|xai)-credentials\.json.*)$/;
const BUILD_ONLY = [".next/cache", "dist", "node_modules/electron"];
const NEEDED = [
	"src/agent/prompts/chat/10-chat.md",
	"src/agent/prompts/chat/tutor-unit.md",
	"src/agent/prompts/language/10-slovak.md",
	"src/agent/prompts/language/10-estonian.md",
	"src/agent/prompts/language/10-russian.md",
	"src/agent/prompts/drawing/10-drawing.md",
	"curriculum/slovak/lexicon.json",
	"curriculum/estonian/course.json",
	"curriculum/russian/course.json",
];

const megabytes = (bytes) => `${(bytes / 1024 ** 2).toFixed(1)} MB`;

function stop(problem) {
	console.error(`The server was not packaged: ${problem}`);
	process.exit(1);
}

function linkFile(from, to) {
	fs.rmSync(to, { force: true });
	try {
		fs.linkSync(from, to);
	} catch {
		// A hard link cannot cross drives.
		fs.copyFileSync(from, to);
	}
}

function linkFolder(from, to) {
	fs.mkdirSync(to, { recursive: true });
	for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
		const [source, target] = [path.join(from, entry.name), path.join(to, entry.name)];
		if (entry.isDirectory()) linkFolder(source, target);
		else linkFile(source, target);
	}
}

if (!fs.existsSync(path.join(SERVER, "server.js"))) stop("run `bun run build` first.");
linkFolder(path.join(NEXT, "static"), path.join(SERVER, ".next", "static"));
linkFolder(PUBLIC, path.join(SERVER, "public"));

const removed = curateStandalone(SERVER);
if (removed.length > 0) console.log(`left out: ${removed.join(", ")}`);
for (const folder of BUILD_ONLY) fs.rmSync(path.join(SERVER, folder), { recursive: true, force: true });
const pruned = pruneStandalonePayload(SERVER);
console.log(`pruned ${megabytes(pruned.totalFreed)} the server never reads`);

const leaked = fs.readdirSync(SERVER).filter((name) => PRIVATE.test(name));
if (leaked.length > 0) stop(`it still holds ${leaked.join(", ")}.`);
const lost = NEEDED.filter((file) => ["", ".br", ".gz"].every((end) => !fs.existsSync(path.join(SERVER, file + end))));
if (lost.length > 0) stop(`the build left out ${lost.join(", ")}.`);

function foldDiacritics(text) {
	return text
		.normalize("NFD")
		.replace(/\p{M}+/gu, "")
		.normalize("NFC");
}

function pushUnique(map, key, entry) {
	if (!key) return;
	const list = map.get(key);
	if (!list) map.set(key, [entry]);
	else if (list[list.length - 1] !== entry && !list.includes(entry)) list.push(entry);
}

function bestByRank(list) {
	if (!list || list.length === 0) return undefined;
	if (list.length === 1) return list[0];
	let best = list[0];
	let bestRank = best.rank ?? 1e9;
	for (let index = 1; index < list.length; index++) {
		const candidate = list[index];
		const candidateRank = candidate.rank ?? 1e9;
		if (candidateRank < bestRank) {
			best = candidate;
			bestRank = candidateRank;
		}
	}
	return best;
}

function readLexiconBuffer(profileDir) {
	const plainPath = path.join(profileDir, "lexicon.json");
	if (fs.existsSync(plainPath)) return fs.readFileSync(plainPath);
	const brotliPath = `${plainPath}.br`;
	if (fs.existsSync(brotliPath)) return zlib.brotliDecompressSync(fs.readFileSync(brotliPath));
	const gzipPath = `${plainPath}.gz`;
	if (fs.existsSync(gzipPath)) return zlib.gunzipSync(fs.readFileSync(gzipPath));
	return null;
}

function buildLexiconFrequencyIndexes(standaloneRoot, { cacheDir, lexiconPayloads } = {}) {
	const curriculumDir = path.join(standaloneRoot, "curriculum");
	if (!fs.existsSync(curriculumDir)) return;
	const wordTokenPattern = /[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu;
	const digitsOnlyPattern = /^\p{N}+$/u;

	for (const profileEntry of fs.readdirSync(curriculumDir, { withFileTypes: true })) {
		if (!profileEntry.isDirectory()) continue;
		const profileDir = path.join(curriculumDir, profileEntry.name);
		const rawBuffer = lexiconPayloads?.get(profileEntry.name) ?? readLexiconBuffer(profileDir);
		if (!rawBuffer) continue;
		const indexPath = path.join(curriculumDir, profileEntry.name, "lexicon-freq.json");
		const cachePath =
			cacheDir && path.join(cacheDir, `freq-v1-${createHash("sha256").update(rawBuffer).digest("hex")}.json`);
		if (cachePath && fs.existsSync(cachePath)) {
			fs.copyFileSync(cachePath, indexPath);
			console.log(`reused cached ${profileEntry.name} lexicon frequency index`);
			continue;
		}
		const parsed = JSON.parse(rawBuffer.toString("utf-8"));
		const words = Array.isArray(parsed.words) ? parsed.words : [];
		const byForm = new Map();
		for (const entry of words) {
			const lemma = entry.lemma ?? entry.sk ?? "";
			if (lemma) pushUnique(byForm, lemma.toLowerCase(), entry);
			if (Array.isArray(entry.forms)) {
				for (const form of entry.forms) {
					if (form) pushUnique(byForm, form.toLowerCase(), entry);
				}
			}
			if (entry.declension) {
				for (const form of entry.declension.singular ?? []) {
					if (form) pushUnique(byForm, form.toLowerCase(), entry);
				}
				for (const form of entry.declension.plural ?? []) {
					if (form) pushUnique(byForm, form.toLowerCase(), entry);
				}
			}
		}
		const byFolded = new Map();
		for (const [lower, entries] of byForm) {
			const folded = foldDiacritics(lower);
			const existing = byFolded.get(folded);
			if (!existing) byFolded.set(folded, entries.length === 1 ? [entries[0]] : [...entries]);
			else {
				for (const entry of entries) {
					if (existing[existing.length - 1] !== entry && !existing.includes(entry)) existing.push(entry);
				}
			}
		}

		const counts = new Map();
		for (const entry of words) {
			for (const example of entry.examples ?? []) {
				if (example.rejected) continue;
				const sentence = example.text ?? example.sk ?? "";
				wordTokenPattern.lastIndex = 0;
				let match;
				while ((match = wordTokenPattern.exec(sentence)) !== null) {
					const token = match[0];
					if (digitsOnlyPattern.test(token)) continue;
					const lower = token.toLowerCase();
					const resolved = bestByRank(byForm.get(lower)) ?? bestByRank(byFolded.get(foldDiacritics(lower)));
					if (resolved) counts.set(resolved.slug, (counts.get(resolved.slug) ?? 0) + 1);
				}
			}
		}

		const ranked = words.filter((entry) => entry.rank !== undefined);
		const oneList = ranked.length > 0 && new Set(ranked.map((entry) => entry.rank)).size > ranked.length * 0.9;
		const maxByCat = new Map();
		for (const entry of ranked) {
			const bucket = oneList ? "" : entry.cat;
			maxByCat.set(bucket, Math.max(maxByCat.get(bucket) ?? 0, entry.rank));
		}
		const rankShare = (entry) =>
			entry.rank === undefined ? 2 : entry.rank / (maxByCat.get(oneList ? "" : entry.cat) ?? entry.rank);
		const order = [...words]
			.sort(
				(left, right) =>
					(counts.get(right.slug) ?? 0) - (counts.get(left.slug) ?? 0) ||
					rankShare(left) - rankShare(right) ||
					left.slug.localeCompare(right.slug, "en"),
			)
			.map((entry) => entry.slug);

		const uses = {};
		for (const [slug, count] of counts) uses[slug] = count;
		const serialized = JSON.stringify({ bytes: rawBuffer.byteLength, count: words.length, order, uses });
		fs.writeFileSync(indexPath, serialized, "utf-8");
		if (cachePath) {
			fs.mkdirSync(cacheDir, { recursive: true });
			fs.writeFileSync(`${cachePath}.tmp`, serialized, "utf-8");
			fs.renameSync(`${cachePath}.tmp`, cachePath);
		}
		console.log(`pre-indexed ${profileEntry.name} lexicon frequency (${order.length} words)`);
	}
}

const curriculum = compressStandaloneCurriculum(SERVER, { cacheDir: CACHE });
if (curriculum.freedBytes > 0) console.log(`compressed the curriculum, ${megabytes(curriculum.freedBytes)} smaller`);
buildLexiconFrequencyIndexes(SERVER, { cacheDir: CACHE, lexiconPayloads: curriculum.lexiconPayloads });
console.log(`the packaged server is in ${path.relative(process.cwd(), SERVER)}`);
