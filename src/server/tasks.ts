import { emit } from "../core/events.ts";

export type TaskKind = "video" | "language";
export type TaskStatus = "running" | "done" | "error";

export interface TaskRecord {
	id: string;
	kind: TaskKind;
	title: string;
	step: string;
	status: TaskStatus;
	startedAt: number;
	finishedAt?: number;
	href?: string;
	error?: string;
	dismissed?: boolean;
	retry?: { label: string; url: string; transcribe: boolean };
	language?: { id: string; english: string };
	note?: string;
}

interface TaskState {
	tasks: Map<string, TaskRecord>;
	aborts: Map<string, AbortController>;
}

const KEY = "__lannaTasks";
function state(): TaskState {
	const g = globalThis as unknown as Record<string, TaskState | undefined>;
	return (g[KEY] ??= { tasks: new Map(), aborts: new Map() });
}

export const TASKS_KEPT = 20;

const TERMINAL_CODES = /\x1b\[[0-9;?]*[A-Za-z]/g;
const ERROR_CHARS = 240;

// Provider SDKs (Anthropic, OpenAI) put the HTTP status and the raw JSON body in Error.message: `400 {"error":{"message":"..."}}`.
const PROVIDER_ERROR = /^(\d{3})\s+(\{.*\})$/s;
const OUT_OF_CREDIT = /usage limits?|credit balance|quota|billing/i;
const AI_MODELS_HINT = "Pick another model in Settings → AI models, or raise the limit with the provider.";

function providerMessage(line: string): string {
	const match = PROVIDER_ERROR.exec(line);
	if (!match) return line;
	let body: unknown;
	try {
		body = JSON.parse(match[2]!);
	} catch {
		return line;
	}
	const record = body as { error?: { message?: unknown } | string; message?: unknown };
	const inner =
		typeof record.error === "object" && typeof record.error?.message === "string"
			? record.error.message
			: typeof record.error === "string"
				? record.error
				: typeof record.message === "string"
					? record.message
					: null;
	if (!inner) return line;
	const sentence = /[.!?]$/.test(inner.trim()) ? inner.trim() : `${inner.trim()}.`;
	return OUT_OF_CREDIT.test(sentence)
		? `The model's API key is out of credit: ${sentence} ${AI_MODELS_HINT}`
		: sentence;
}

export function briefError(message: string): string {
	const lines = message
		.replace(TERMINAL_CODES, "")
		.split(/\r\n|\r|\n/)
		.map((line) => line.trim())
		.filter(Boolean);
	const last = lines.length ? providerMessage(lines[lines.length - 1]!) : "Something went wrong";
	return last.length > ERROR_CHARS ? `${last.slice(0, ERROR_CHARS - 3)}...` : last;
}

const changed = () => emit("activity-changed", {});

export function startTask(init: {
	id: string;
	kind: TaskKind;
	title: string;
	step: string;
	now?: number;
	language?: TaskRecord["language"];
}): { task: TaskRecord; signal: AbortSignal; fresh: boolean } {
	const s = state();
	const running = s.tasks.get(init.id);
	if (running?.status === "running") return { task: running, signal: s.aborts.get(init.id)!.signal, fresh: false };
	const controller = new AbortController();
	const task: TaskRecord = {
		id: init.id,
		kind: init.kind,
		title: init.title,
		step: init.step,
		status: "running",
		startedAt: init.now ?? Date.now(),
		...(init.language ? { language: init.language } : {}),
	};
	s.tasks.set(init.id, task);
	s.aborts.set(init.id, controller);
	changed();
	return { task, signal: controller.signal, fresh: true };
}

export function updateTask(id: string, patch: Partial<Pick<TaskRecord, "title" | "step">>): void {
	const task = state().tasks.get(id);
	if (!task || task.status !== "running") return;
	if (patch.title !== undefined) task.title = patch.title;
	if (patch.step !== undefined) task.step = patch.step;
	changed();
}

function end(id: string, patch: Partial<TaskRecord> & { status: "done" | "error" }): void {
	const s = state();
	const task = s.tasks.get(id);
	if (!task || task.status !== "running") return;
	const shown = patch.error === undefined ? patch : { ...patch, error: briefError(patch.error) };
	Object.assign(task, shown, { finishedAt: Date.now() });
	s.aborts.delete(id);
	const finished = [...s.tasks.values()]
		.filter((t) => t.status !== "running")
		.sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0));
	for (const old of finished.slice(0, Math.max(0, finished.length - TASKS_KEPT))) s.tasks.delete(old.id);
	changed();
}

export function finishTask(id: string, patch: { title?: string; href?: string; note?: string } = {}): void {
	end(id, { status: "done", step: "Ready", ...patch });
}

export function failTask(id: string, error: string, retry?: TaskRecord["retry"]): void {
	end(id, { status: "error", step: "Failed", error, ...(retry ? { retry } : {}) });
}

export function abortTask(id: string): boolean {
	const controller = state().aborts.get(id);
	if (!controller || state().tasks.get(id)?.status !== "running") return false;
	controller.abort();
	return true;
}

export function dismissTask(id: string): boolean {
	const task = state().tasks.get(id);
	if (!task || task.status === "running" || task.dismissed) return false;
	task.dismissed = true;
	changed();
	return true;
}

export function removeTask(id: string): boolean {
	const s = state();
	const task = s.tasks.get(id);
	if (!task || task.status === "running") return false;
	s.tasks.delete(id);
	changed();
	return true;
}

export function clearFinishedTasks(): number {
	const s = state();
	const done = [...s.tasks.values()].filter((t) => t.status !== "running");
	for (const t of done) s.tasks.delete(t.id);
	if (done.length) changed();
	return done.length;
}

export function listTasks(): TaskRecord[] {
	return [...state().tasks.values()].sort((a, b) => a.startedAt - b.startedAt).map((t) => ({ ...t }));
}

export function resetTasks(): void {
	const s = state();
	s.tasks.clear();
	s.aborts.clear();
}
