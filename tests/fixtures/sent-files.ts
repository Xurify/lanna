import * as fs from "node:fs";
import * as path from "node:path";
import { PATHS } from "../../config.ts";

export function sendCopy(source: string, relative: string): string {
	const target = path.join(PATHS.sentFiles, relative);
	fs.mkdirSync(path.dirname(target), { recursive: true });
	fs.copyFileSync(source, target);
	return fs.realpathSync.native(target);
}

export function unsend(folder: string): void {
	fs.rmSync(path.join(PATHS.sentFiles, folder), { recursive: true, force: true });
}
