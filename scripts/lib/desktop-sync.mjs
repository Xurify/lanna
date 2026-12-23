import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const WORK_DIR = ".lanna-sync";
const STAMP = "local-install.json";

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

const hash = (data) => createHash("sha1").update(data).digest("hex");

export async function treeHashes(root) {
	const files = new Map();
	const walk = async (directory) => {
		const names = await fs.promises.readdir(path.join(root, directory));
		await Promise.all(
			names.map(async (name) => {
				const relative = directory ? `${directory}/${name}` : name;
				const full = path.join(root, relative);
				if ((await fs.promises.stat(full)).isDirectory()) await walk(relative);
				else files.set(relative, hash(await fs.promises.readFile(full)));
			}),
		);
	};
	await walk("");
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

export function writeStamp(resources, stamp) {
	fs.writeFileSync(path.join(resources, STAMP), JSON.stringify({ packaging: stamp }));
}

export function fullInstallReason({ root, resources, exe }) {
	if (!fs.existsSync(exe)) return "Lanna is not installed yet";
	if (fs.existsSync(path.join(resources, WORK_DIR))) return "the last quick install did not finish";
	const stampFile = path.join(resources, STAMP);
	if (!fs.existsSync(stampFile)) return "the installed copy did not come from this command";
	let installed;
	try {
		installed = JSON.parse(fs.readFileSync(stampFile, "utf8")).packaging;
	} catch {
		return "the installed copy's record cannot be read";
	}
	return installed === packagingStamp(root) ? null : "Electron, the version, the icon or the packaging setup changed";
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
