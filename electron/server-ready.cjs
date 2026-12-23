const http = require("node:http");

const READY_PATTERN = /Ready in\b|Local:\s+http/i;
const DEFAULT_TIMEOUT_MS = 30_000;
const PROBE_DELAYS_MS = [15, 25, 40, 60, 100];

function waitUntilUp(url, options = {}) {
	const child = options.child ?? null;
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	const probeTimeoutMs = options.probeTimeoutMs ?? 10_000;
	const httpModule = options.httpModule ?? http;

	return new Promise((resolve, reject) => {
		let settled = false;
		let probeInFlight = false;
		let probeQueued = false;
		let attemptIndex = 0;
		let retryTimer = null;
		let activeRequest = null;

		const deadlineTimer = setTimeout(() => {
			finishError(Object.assign(new Error(`server never answered on ${url}`), { code: "SERVER_SLOW" }));
		}, timeoutMs);

		function cleanup() {
			clearTimeout(deadlineTimer);
			if (retryTimer !== null) {
				clearTimeout(retryTimer);
				retryTimer = null;
			}
			if (activeRequest) {
				activeRequest.destroy();
				activeRequest = null;
			}
			if (child) {
				child.stdout?.off?.("data", handleStdout);
				child.off?.("exit", handleExit);
			}
		}

		function finishSuccess() {
			if (settled) return;
			settled = true;
			cleanup();
			resolve(true);
		}

		function finishError(error) {
			if (settled) return;
			settled = true;
			cleanup();
			reject(error);
		}

		function scheduleRetry() {
			if (settled) return;
			const delay = PROBE_DELAYS_MS[Math.min(attemptIndex, PROBE_DELAYS_MS.length - 1)];
			attemptIndex += 1;
			retryTimer = setTimeout(() => {
				retryTimer = null;
				probeNow();
			}, delay);
		}

		function probeNow() {
			if (settled) return;
			if (probeInFlight) {
				probeQueued = true;
				return;
			}
			if (retryTimer !== null) {
				clearTimeout(retryTimer);
				retryTimer = null;
			}
			probeInFlight = true;
			probeQueued = false;

			const request = httpModule.get(url, (response) => {
				response.resume();
				activeRequest = null;
				probeInFlight = false;
				if (response.statusCode !== undefined) {
					finishSuccess();
				} else if (probeQueued) {
					probeNow();
				} else {
					scheduleRetry();
				}
			});
			activeRequest = request;
			request.setTimeout(probeTimeoutMs, () => {
				request.destroy(new Error("probe timeout"));
			});
			request.on("error", () => {
				activeRequest = null;
				probeInFlight = false;
				if (settled) return;
				if (probeQueued) {
					probeNow();
				} else {
					scheduleRetry();
				}
			});
		}

		function handleStdout(chunk) {
			if (settled) return;
			const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
			if (READY_PATTERN.test(text)) {
				probeNow();
			}
		}

		function handleExit(code, signal) {
			finishError(
				Object.assign(new Error(`server exited before answering on ${url} (code=${code} signal=${signal})`), {
					code: "SERVER_EXITED",
				}),
			);
		}

		if (child) {
			if (child.exitCode !== null || child.signalCode !== null) {
				handleExit(child.exitCode, child.signalCode);
				return;
			}
			child.stdout?.on?.("data", handleStdout);
			child.once?.("exit", handleExit);
		}

		probeNow();
	});
}

module.exports = { waitUntilUp };
