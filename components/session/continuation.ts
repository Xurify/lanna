import { replyOwed, type LannaMessage } from "../../src/core";
import { visibleError } from "./project";
import type { SessionData } from "./state";

export function continuationOwed(data: SessionData, record: readonly LannaMessage[]): boolean {
	return (
		data.status === "ready" && !data.automaticContinuationBlocked && visibleError(data) === null && replyOwed(record)
	);
}
