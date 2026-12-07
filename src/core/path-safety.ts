import path from "node:path";

export type PathContract = Pick<typeof path, "resolve" | "relative" | "isAbsolute" | "sep">;

export function isWithinDir(parent: string, child: string, pathApi: PathContract = path): boolean {
	const resolvedParent = pathApi.resolve(parent);
	const resolvedChild = pathApi.resolve(child);
	const relative = pathApi.relative(resolvedParent, resolvedChild);
	if (relative === "") return true;
	// On Windows, path.relative returns an absolute path when parent and child sit on different drives.
	if (pathApi.isAbsolute(relative)) return false;
	return relative !== ".." && !relative.startsWith(`..${pathApi.sep}`);
}

export function isStrictSubpath(parent: string, child: string, pathApi: PathContract = path): boolean {
	const resolvedParent = pathApi.resolve(parent);
	const resolvedChild = pathApi.resolve(child);
	const relative = pathApi.relative(resolvedParent, resolvedChild);
	if (relative === "" || pathApi.isAbsolute(relative)) return false;
	return relative !== ".." && !relative.startsWith(`..${pathApi.sep}`);
}
