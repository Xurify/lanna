// electron-builder afterPack hook:
//   macOS: actool's fallback icns caps at 256px, so replace it with build/icon.icns.
//   Windows/Linux: trim Chromium locales/*.pak to en-US.pak (matching mac.electronLanguages: [en]).
const fs = require("node:fs");
const path = require("node:path");

const KEPT_ELECTRON_LOCALES = new Set(["en-US.pak", "en-US.pak.info"]);

module.exports = async function afterPack(context) {
	if (context.electronPlatformName === "darwin") {
		const appBundle = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
		const target = path.join(appBundle, "Contents", "Resources", "icon.icns");
		const source = path.join(context.packager.info.projectDir, "build", "icon.icns");
		fs.copyFileSync(source, target);
		console.log(`[after-pack] pre-Tahoe fallback icns (full-res) → ${target}`);
		return;
	}

	const localesDir = path.join(context.appOutDir, "locales");
	if (!fs.existsSync(localesDir)) return;
	let removedCount = 0;
	for (const entry of fs.readdirSync(localesDir)) {
		if (KEPT_ELECTRON_LOCALES.has(entry)) continue;
		fs.rmSync(path.join(localesDir, entry), { force: true });
		removedCount += 1;
	}
	if (removedCount > 0) {
		console.log(`[after-pack] pruned ${removedCount} unused Chromium locale packs from ${localesDir}`);
	}
};
