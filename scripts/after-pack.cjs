// electron-builder runs this on each packaged app before it makes the installer.

const fs = require("node:fs");
const path = require("node:path");

function useFullSizeMacIcon({ appOutDir, packager }) {
	// Apple's actool writes a fallback icon for macOS before 26 that stops at 256 pixels.
	const resources = path.join(appOutDir, `${packager.appInfo.productFilename}.app`, "Contents", "Resources");
	fs.copyFileSync(path.join(packager.info.projectDir, "build", "icon.icns"), path.join(resources, "icon.icns"));
}

function dropOtherLanguages({ appOutDir }) {
	// Chromium ships its own menus and dialogs in about 50 languages; mac.electronLanguages does this on macOS.
	const folder = path.join(appOutDir, "locales");
	if (!fs.existsSync(folder)) return;
	for (const name of fs.readdirSync(folder)) if (!name.startsWith("en-US.pak")) fs.rmSync(path.join(folder, name));
}

module.exports = async function afterPack(context) {
	if (context.electronPlatformName === "darwin") useFullSizeMacIcon(context);
	else dropOtherLanguages(context);
};
