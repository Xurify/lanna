import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PATHS } from "../../config.ts";
import { isWithinDir } from "../core/path-safety.ts";
import { localFiles, type Bucket } from "./cloud-backup.ts";

const NO_FOLDER = "No folder chosen yet. Choose one above first.";

/** The folder is not there at all: an unplugged drive, or one the learner deleted. */
export class FolderGone extends Error {
	constructor(folder: string) {
		super(
			`The folder ${folder} is not there, so nothing could be compared. Plug the drive back in, or choose another folder.`,
		);
	}
}

/** The chosen path cannot hold a copy: it is a file, it cannot be made, or it sits with the data folder itself. */
export class FolderUnusable extends Error {}

export function suggestedFolder(): string {
	return path.join(os.homedir(), "Lanna backup");
}

/** A path typed or pasted by hand: quotes from Explorer's "Copy as path" and a leading ~ both come through here. */
export function resolveFolder(raw: string): string {
	const trimmed = raw.trim().replace(/^"(.*)"$/, "$1");
	if (trimmed === "~") return os.homedir();
	if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) return path.join(os.homedir(), trimmed.slice(2));
	return path.resolve(trimmed);
}

function holds(parent: string, child: string): boolean {
	return isWithinDir(parent, child);
}

export async function prepareFolder(folder: string): Promise<void> {
	if (holds(folder, PATHS.base) || holds(PATHS.base, folder))
		throw new FolderUnusable("Choose a folder away from the data folder, so the copy cannot hold itself.");
	const existing = await fs.promises.stat(folder).catch(() => null);
	if (existing && !existing.isDirectory()) throw new FolderUnusable(`${folder} is a file, not a folder.`);
	try {
		await fs.promises.mkdir(folder, { recursive: true });
	} catch (error) {
		throw folderNotMade(folder, error);
	}
}

export function folderNotMade(folder: string, error: unknown): FolderUnusable {
	const code = (error as NodeJS.ErrnoException | null)?.code;
	if (code === "ENOENT")
		return new FolderUnusable(
			`There is nothing at ${folder} to write to. Plug the drive in, or choose another folder.`,
		);
	if (code === "EACCES" || code === "EPERM")
		return new FolderUnusable(`Lanna is not allowed to write in ${folder}. Choose another folder.`);
	return new FolderUnusable(
		`Lanna could not make ${folder}: ${error instanceof Error ? error.message : String(error)}`,
	);
}

export function folderBucket(folder: string | null): Bucket {
	if (!folder) throw new FolderUnusable(NO_FOLDER);
	return {
		async list() {
			const stat = await fs.promises.stat(folder).catch((error: NodeJS.ErrnoException) => {
				if (error.code === "ENOENT") throw new FolderGone(folder);
				throw error;
			});
			if (!stat.isDirectory()) throw new FolderUnusable(`${folder} is a file, not a folder.`);
			return localFiles(folder);
		},
		async put(file, data) {
			const target = path.join(folder, file);
			await fs.promises.mkdir(path.dirname(target), { recursive: true });
			const tmp = `${target}.part`;
			await fs.promises.writeFile(tmp, data);
			await fs.promises.rename(tmp, target);
		},
		async get(file) {
			return fs.promises.readFile(path.join(folder, file));
		},
		async remove(file) {
			const root = path.resolve(folder);
			await fs.promises.unlink(path.join(root, file));
			let dir = path.dirname(path.join(root, file));
			while (dir !== root && (await fs.promises.readdir(dir)).length === 0) {
				await fs.promises.rmdir(dir);
				dir = path.dirname(dir);
			}
		},
	};
}
