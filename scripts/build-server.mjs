import * as fs from "node:fs";
import * as path from "node:path";
import { curateStandalone } from "./standalone-payload.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const STANDALONE = path.join(ROOT, ".next", "standalone");

const copyTree = (from, to) => {
	fs.cpSync(from, to, { recursive: true });
};

const exists = (p) => fs.existsSync(p);

if (!exists(path.join(STANDALONE, "server.js"))) {
	console.error("[build-server] .next/standalone/server.js missing — run `next build` first (output: 'standalone').");
	process.exit(1);
}

const staticFrom = path.join(ROOT, ".next", "static");
const staticTo = path.join(STANDALONE, ".next", "static");
if (!exists(staticFrom)) {
	console.error("[build-server] .next/static missing — the build looks incomplete.");
	process.exit(1);
}
copyTree(staticFrom, staticTo);
if (exists(path.join(ROOT, "public"))) {
	copyTree(path.join(ROOT, "public"), path.join(STANDALONE, "public"));
}

// The trace can sweep the whole checkout, including data/, auth.json and the
// repo's own docs and logs, so the payload is cut down to what the server reads
// at runtime (scripts/standalone-payload.mjs) and then checked.
const removed = curateStandalone(STANDALONE);
if (removed.length) console.log(`[build-server] removed from the payload: ${removed.join(", ")}`);

for (const extra of [path.join(".next", "cache"), "dist", path.join("node_modules", "electron")]) {
	const target = path.join(STANDALONE, extra);
	if (exists(target)) {
		fs.rmSync(target, { recursive: true, force: true });
		console.log(`[build-server] removed build-only payload: ${extra}`);
	}
}

const subscriptionSecrets = fs
	.readdirSync(STANDALONE)
	.filter((name) => /^(chatgpt|github-copilot|xai)-credentials\.json/.test(name));
for (const secret of ["data", "auth.json", ...subscriptionSecrets, ".env", ".env.local"]) {
	if (exists(path.join(STANDALONE, secret))) {
		console.error(`[build-server] REFUSING: standalone still contains ${secret} after curation.`);
		process.exit(1);
	}
}

for (const asset of [
	path.join("src", "agent", "prompts", "chat", "10-chat.md"),
	path.join("src", "agent", "prompts", "chat", "tutor-unit.md"),
	path.join("src", "agent", "prompts", "language", "10-slovak.md"),
	path.join("src", "agent", "prompts", "language", "10-estonian.md"),
	path.join("src", "agent", "prompts", "language", "10-russian.md"),
	path.join("src", "agent", "prompts", "drawing", "10-drawing.md"),
	path.join("curriculum", "slovak", "lexicon.json"),
	path.join("curriculum", "estonian", "course.json"),
	path.join("curriculum", "russian", "course.json"),
]) {
	if (!exists(path.join(STANDALONE, asset))) {
		console.error(`[build-server] prompt asset missing from the trace: ${asset}`);
		process.exit(1);
	}
}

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

function buildLexiconFrequencyIndexes(standaloneRoot) {
	const curriculumDir = path.join(standaloneRoot, "curriculum");
	if (!exists(curriculumDir)) return;
	const wordTokenPattern = /[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu;
	const digitsOnlyPattern = /^\p{N}+$/u;

	for (const profileEntry of fs.readdirSync(curriculumDir, { withFileTypes: true })) {
		if (!profileEntry.isDirectory()) continue;
		const lexiconFile = path.join(curriculumDir, profileEntry.name, "lexicon.json");
		if (!exists(lexiconFile)) continue;
		const rawBuffer = fs.readFileSync(lexiconFile);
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
					left.slug.localeCompare(right.slug),
			)
			.map((entry) => entry.slug);

		const uses = {};
		for (const [slug, count] of counts) uses[slug] = count;
		const indexPath = path.join(curriculumDir, profileEntry.name, "lexicon-freq.json");
		fs.writeFileSync(
			indexPath,
			JSON.stringify({ bytes: rawBuffer.byteLength, count: words.length, order, uses }),
			"utf-8",
		);
		console.log(`[build-server] pre-indexed ${profileEntry.name} lexicon frequency (${order.length} words)`);
	}
}

buildLexiconFrequencyIndexes(STANDALONE);

console.log("[build-server] server payload ready:", STANDALONE);
