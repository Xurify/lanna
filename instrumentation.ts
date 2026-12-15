export async function register() {
	if (process.env.NEXT_RUNTIME !== "nodejs") return;
	await import("./config.ts");
	await import("./src/server/request-language.ts");
	await import("./src/server/subscription-credentials-init.ts");
	const backgroundTimer = setTimeout(() => {
		const port = Number(process.env.PORT);
		if (Number.isInteger(port) && port > 0) {
			void import("./src/server/remote-access-store.ts")
				.then(({ readAccess }) => {
					if (!readAccess().enabled) return;
					return import("./src/server/tailscale-serve.ts").then(({ reconcileServe }) => reconcileServe(port));
				})
				.catch(() => {});
		}
		void import("./src/server/watch-transcribe.ts")
			.then(({ warmTranscriptionCheck }) => {
				warmTranscriptionCheck();
			})
			.catch(() => {});
	}, 1_500);
	backgroundTimer.unref?.();
}
