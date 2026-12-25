import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mediaDirectory, migrateMediaLibraries } from "./src/store/media-directory.ts";

export const ROOT = path.dirname(fileURLToPath(import.meta.url));

const BASE_DATA_ROOT = process.env.LANNA_DATA_DIR
	? path.resolve(process.env.LANNA_DATA_DIR)
	: underTestRunner()
		? testDataRoot()
		: path.join(ROOT, "data");

migrateMediaLibraries(BASE_DATA_ROOT);

function underTestRunner(): boolean {
	return process.env.NODE_ENV === "test" || process.env.NODE_TEST_CONTEXT !== undefined;
}

function testDataRoot(): string {
	const dir = path.join(os.tmpdir(), `lanna-test-data-${process.pid}`);
	fs.mkdirSync(dir, { recursive: true });
	return dir;
}

export const LANGUAGE_PROFILES = ["slovak"] as const;
export type LanguageProfile = string;

const PROFILE_FILE = path.join(BASE_DATA_ROOT, "profile.json");

const LANGUAGES_DIR = path.join(BASE_DATA_ROOT, "languages");
const PROFILE_ID_RE = /^[a-z][a-z-]{1,31}$/;

export function addedLanguageIds(): string[] {
	let names: string[];
	try {
		names = fs.readdirSync(/*turbopackIgnore: true*/ LANGUAGES_DIR);
	} catch {
		return [];
	}
	return names
		.filter(
			(id) =>
				PROFILE_ID_RE.test(id) &&
				!(LANGUAGE_PROFILES as readonly string[]).includes(id) &&
				["language.json", "course.json"].every((f) =>
					fs.existsSync(path.join(/*turbopackIgnore: true*/ LANGUAGES_DIR, id, f)),
				),
		)
		.sort();
}

export function readAddedLanguage(id: string): unknown {
	if (!PROFILE_ID_RE.test(id)) return null;
	try {
		return JSON.parse(
			fs.readFileSync(path.join(/*turbopackIgnore: true*/ LANGUAGES_DIR, id, "language.json"), "utf-8"),
		);
	} catch {
		return null;
	}
}

function languageProfiles(): string[] {
	return [...LANGUAGE_PROFILES, ...addedLanguageIds()];
}

export function isLanguageProfile(v: unknown): v is LanguageProfile {
	return typeof v === "string" && languageProfiles().includes(v);
}

interface ProfileChoice {
	active?: string;
	hidden: string[];
}

export function readProfileChoice(): ProfileChoice {
	try {
		const parsed: unknown = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ PROFILE_FILE, "utf-8"));
		const r = parsed && typeof parsed === "object" ? (parsed as { active?: unknown; hidden?: unknown }) : {};
		const hidden = Array.isArray(r.hidden)
			? r.hidden.filter(
					(h): h is string => typeof h === "string" && (LANGUAGE_PROFILES as readonly string[]).includes(h),
				)
			: [];
		return { ...(typeof r.active === "string" ? { active: r.active } : {}), hidden: [...new Set(hidden)] };
	} catch {
		return { hidden: [] };
	}
}

export function saveProfileChoice(patch: Partial<ProfileChoice>): ProfileChoice {
	const next = { ...readProfileChoice(), ...patch };
	const out: Record<string, unknown> = {};
	if (next.active) out.active = next.active;
	if (next.hidden.length) out.hidden = [...new Set(next.hidden)];
	fs.mkdirSync(path.dirname(PROFILE_FILE), { recursive: true });
	fs.writeFileSync(PROFILE_FILE, JSON.stringify(out), "utf-8");
	return next;
}

export function shownProfiles(): string[] {
	const hidden = new Set(readProfileChoice().hidden);
	const active = activeProfile();
	return languageProfiles().filter((id) => id === active || !hidden.has(id));
}

export function curriculumFile(profile: string, name: string): string {
	const shipped = path.join(/*turbopackIgnore: true*/ ROOT, "curriculum", profile, name);
	if (fs.existsSync(/*turbopackIgnore: true*/ shipped)) return shipped;
	const shippedBrotli = `${shipped}.br`;
	if (fs.existsSync(/*turbopackIgnore: true*/ shippedBrotli)) return shippedBrotli;
	const shippedGzip = `${shipped}.gz`;
	if (fs.existsSync(/*turbopackIgnore: true*/ shippedGzip)) return shippedGzip;
	const added = path.join(/*turbopackIgnore: true*/ LANGUAGES_DIR, profile, name);
	return fs.existsSync(/*turbopackIgnore: true*/ added) ? added : shipped;
}

export function repoCheatsheetsDir(profile: string = activeProfile()): string {
	if (process.env.LANNA_REPO_CHEATSHEETS_DIR)
		return path.join(path.resolve(process.env.LANNA_REPO_CHEATSHEETS_DIR), profile);
	if (underTestRunner()) return path.join(BASE_DATA_ROOT, "repo-cheatsheets", profile);
	return path.join(ROOT, "curriculum", profile, "cheatsheets");
}

// `next dev` evaluates this module again for each route it compiles and after
// HMR, all in one process, so shared state lives on globalThis, per data folder.
interface Running {
	profile: LanguageProfile;
	borrowed?: LanguageProfile;
	pinnedCourse?: unknown;
}
const RUNNING = ((globalThis as { __lannaRunning?: Record<string, Running> }).__lannaRunning ??= {});

const COURSE_KEY = "__lannaCourse";
const COURSE_RECHECK_MS = 1000;
const COURSES = ((
	globalThis as { __lannaCourses?: Map<string, { file: string; mtimeMs: number; checkedAt: number; course: unknown }> }
).__lannaCourses ??= new Map());

function courseFile(profile: LanguageProfile): string {
	const checkedFile = path.join(/*turbopackIgnore: true*/ LANGUAGES_DIR, profile, "course.json");
	const shippedFile = path.join(/*turbopackIgnore: true*/ ROOT, "curriculum", profile, "course.json");
	return fs.existsSync(/*turbopackIgnore: true*/ checkedFile)
		? checkedFile
		: fs.existsSync(/*turbopackIgnore: true*/ shippedFile)
			? shippedFile
			: checkedFile;
}

function readCourse(profile: LanguageProfile): unknown {
	if ((LANGUAGE_PROFILES as readonly string[]).includes(profile)) return undefined;
	const key = `${LANGUAGES_DIR}\0${profile}`;
	const kept = COURSES.get(key);
	const now = Date.now();
	if (kept && now - kept.checkedAt < COURSE_RECHECK_MS) return kept.course;
	const file = courseFile(profile);
	let mtimeMs: number;
	try {
		mtimeMs = fs.statSync(/*turbopackIgnore: true*/ file).mtimeMs;
	} catch {
		COURSES.set(key, { file, mtimeMs: -1, checkedAt: now, course: undefined });
		return undefined;
	}
	if (kept?.file === file && kept.mtimeMs === mtimeMs) {
		kept.checkedAt = now;
		return kept.course;
	}
	try {
		const course: unknown = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file, "utf-8"));
		COURSES.set(key, { file, mtimeMs, checkedAt: now, course });
		return course;
	} catch {
		return undefined;
	}
}

function bootProfile(): LanguageProfile {
	if (isLanguageProfile(process.env.LANNA_PROFILE)) return process.env.LANNA_PROFILE;
	const { active } = readProfileChoice();
	return isLanguageProfile(active) ? active : "slovak";
}

function running(): Running {
	let r = RUNNING[PROFILE_FILE];
	if (!r) r = RUNNING[PROFILE_FILE] = { profile: bootProfile() };
	return r;
}

type RequestProfile = () => LanguageProfile | undefined;
const REQUEST_PROFILE_KEY = "__lannaRequestProfile";

export function setRequestProfile(resolve: RequestProfile): void {
	(globalThis as Record<string, unknown>)[REQUEST_PROFILE_KEY] = resolve;
}

function requestProfile(): LanguageProfile | undefined {
	return ((globalThis as Record<string, unknown>)[REQUEST_PROFILE_KEY] as RequestProfile | undefined)?.();
}

export function defaultProfile(): LanguageProfile {
	return running().profile;
}

export function activeProfile(): LanguageProfile {
	const r = running();
	return r.borrowed ?? requestProfile() ?? r.profile;
}

function installCourse(): void {
	const g = globalThis as Record<string, unknown>;
	const found = Object.getOwnPropertyDescriptor(g, COURSE_KEY);
	if (found?.get) return;
	if (found && found.value !== undefined) running().pinnedCourse = found.value;
	Object.defineProperty(g, COURSE_KEY, {
		configurable: true,
		get: () => running().pinnedCourse ?? readCourse(activeProfile()),
		set: (course: unknown) => {
			running().pinnedCourse = course;
		},
	});
}

export function switchProfile(profile: LanguageProfile): void {
	if (!isLanguageProfile(profile)) throw new Error(`"${profile}" is not one of your languages`);
	const r = running();
	r.profile = profile;
	r.pinnedCourse = undefined;
	saveProfileChoice({ active: profile });
}

export function withProfile<T>(profile: LanguageProfile, fn: () => T): T {
	if (profile === activeProfile()) return fn();
	const r = running();
	const before = r.borrowed;
	r.borrowed = profile;
	try {
		return fn();
	} finally {
		r.borrowed = before;
	}
}

installCourse();
running();

const dataRoot = () => path.join(BASE_DATA_ROOT, "profiles", activeProfile());

export const PATHS = {
	root: ROOT,
	base: BASE_DATA_ROOT,
	get data() {
		return dataRoot();
	},
	get sentFiles() {
		return path.join(dataRoot(), "sources");
	},
	curriculum: path.join(ROOT, "curriculum"),
	languages: LANGUAGES_DIR,
	audio: path.join(BASE_DATA_ROOT, "audio"),
	audioLegacy: path.join(BASE_DATA_ROOT, "cache", "audio"),
	get lessons() {
		return path.join(dataRoot(), "lessons");
	},
	get stories() {
		return path.join(dataRoot(), "stories");
	},
	get speak() {
		return path.join(dataRoot(), "speak");
	},
	get placement() {
		return path.join(dataRoot(), "placement");
	},
	get fluency() {
		return path.join(dataRoot(), "fluency");
	},
	get line() {
		return path.join(dataRoot(), "line");
	},
	get media() {
		return mediaDirectory(dataRoot());
	},
	exports: path.join(BASE_DATA_ROOT, "export"),
	get distractors() {
		return path.join(dataRoot(), "distractors");
	},
	get review() {
		return path.join(dataRoot(), "review");
	},
	get writing() {
		return path.join(dataRoot(), "writing.jsonl");
	},
	get writtenTexts() {
		return path.join(dataRoot(), "written-texts.jsonl");
	},
	get saved() {
		return path.join(dataRoot(), "saved");
	},
	get islands() {
		return path.join(dataRoot(), "islands");
	},
	get cheatsheets() {
		return path.join(dataRoot(), "cheatsheets");
	},
	get chats() {
		return path.join(dataRoot(), "chats");
	},
} as const;
export const SETTINGS_FILE = path.join(BASE_DATA_ROOT, "settings.json");

export const DECLARE_WIDGETS_DIR = path.join(BASE_DATA_ROOT, "declare-widgets");

export const AUTH_FILE = process.env.LANNA_AUTH_FILE
	? path.resolve(process.env.LANNA_AUTH_FILE)
	: underTestRunner()
		? path.join(BASE_DATA_ROOT, "auth.json")
		: path.join(ROOT, "auth.json");
