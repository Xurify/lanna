// On macOS, setting process.title in Electron's Node mode checks in with Launch Services under the main app bundle.
// That creates an unwanted foreground application registration.
if (
	process.platform === "darwin" &&
	process.env.ELECTRON_RUN_AS_NODE === "1" &&
	process.env.LANNA_DESKTOP_SERVER === "1"
) {
	let title = process.title;
	Object.defineProperty(process, "title", {
		configurable: true,
		enumerable: true,
		get: () => title,
		set: (value) => {
			title = String(value);
		},
	});
}
