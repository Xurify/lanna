import fs from "node:fs";
import path from "node:path";
import { activeProfile, curriculumFile, PATHS } from "../../config.ts";

const PROMPTS = path.join(PATHS.root, "src", "agent", "prompts");
const SHARED_WITH_THE_CHAT = ["10-voice.md", "15-accuracy.md"];
const NUMBERED_FILE = /^\d+-[\w-]+\.md$/;

interface InstructionFile {
	name: string;
	file: string;
}

function numberedFiles(folder: string): InstructionFile[] {
	return fs
		.readdirSync(path.join(PROMPTS, folder))
		.filter((name) => NUMBERED_FILE.test(name))
		.toSorted()
		.map((name) => ({ name: `${folder}/${name}`, file: path.join(PROMPTS, folder, name) }));
}

function languageFiles(profile: string): InstructionFile[] {
	const builtIn = numberedFiles("language").filter(({ name }) => name.endsWith(`-${profile}.md`));
	if (builtIn.length > 0) return builtIn;
	const added = curriculumFile(profile, "prompt.md");
	return fs.existsSync(added) ? [{ name: `language/10-${profile}.md`, file: added }] : [];
}

export function instructionFiles(): InstructionFile[] {
	return [
		...numberedFiles("chat"),
		...languageFiles(activeProfile()),
		...SHARED_WITH_THE_CHAT.map((name) => ({ name: `shared/${name}`, file: path.join(PROMPTS, "shared", name) })),
	];
}

const written = new Map<string, string>();

export function tutorInstructions(): string {
	const profile = activeProfile();
	const instructions =
		written.get(profile) ??
		instructionFiles()
			.map(({ file }) => fs.readFileSync(file, "utf-8").trim())
			.filter(Boolean)
			.join("\n\n---\n\n");
	written.set(profile, instructions);
	return instructions;
}
