import type { BackgroundTask } from "@/src/core";

async function post(address: string, body: object): Promise<boolean> {
	try {
		const response = await fetch(address, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
		});
		return response.ok;
	} catch {
		return false;
	}
}

export const dismissTask = (id: string) => post("/api/tasks", { action: "dismiss", id });
export const removeTask = (id: string) => post("/api/tasks", { action: "remove", id });
export const clearFinishedTasks = () => post("/api/tasks", { action: "clear" });
export const stopTask = (id: string) => post("/api/activity/abort", { kind: "task", id });

export async function prepareAgain({ url, transcribe }: NonNullable<BackgroundTask["retry"]>): Promise<boolean> {
	return post("/api/watch", { action: "add", url, transcribe, background: true });
}
