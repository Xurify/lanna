import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const EXPANDED = "lint/theme.generated.css";
const LIGHT_DARK = /light-dark\(((?:[^(),]|\([^()]*\))*),\s*((?:[^()]|\([^()]*\))*)\)/g;

// Outtrue 1.1.1 measures text contrast but does not read light-dark(), so it gets one block for each appearance.
export function expandedTheme(): string {
	const palette = fs.readFileSync(path.join(ROOT, "app/styles/palette.css"), "utf8");
	const focusStyles = ["app/styles/base.css", "app/quiet.css"].map((file) =>
		fs.readFileSync(path.join(ROOT, file), "utf8"),
	);
	const theme = fs.readFileSync(path.join(ROOT, "app/globals.css"), "utf8");
	const tokens = palette.slice(palette.indexOf("{") + 1, palette.indexOf("\n}"));
	const css = [
		'@import "tailwindcss";',
		"@custom-variant dark (&:is(.dark *));",
		`:root {${tokens.replace(LIGHT_DARK, "$1")}\n}`,
		`.dark {${tokens.replace(LIGHT_DARK, "$2")}\n}`,
		theme.slice(theme.indexOf("@theme {")),
		...focusStyles,
	].join("\n\n");
	fs.writeFileSync(path.join(ROOT, EXPANDED), css);
	return EXPANDED;
}
