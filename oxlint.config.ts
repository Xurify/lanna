import { withBaseline } from "outtrue";
import recommended from "outtrue/configs/recommended.json" with { type: "json" };
import { defineConfig, type OxlintConfig } from "oxlint";

import baseline from "./lint/outtrue-baseline.json" with { type: "json" };
import { expandedTheme } from "./lint/theme.ts";

// A JSON import types each severity as string; the preset only uses "error" and "warn".
const outtrue = recommended as Pick<OxlintConfig, "jsPlugins" | "rules">;

export default defineConfig(
	withBaseline(
		{
			plugins: ["typescript", "react", "nextjs", "import", "node"],
			categories: {
				correctness: "error",
			},
			jsPlugins: outtrue.jsPlugins,
			settings: { outtrue: { theme: [expandedTheme()] } },
			rules: {
				...outtrue.rules,
				"typescript/no-explicit-any": "off",
				"nextjs/no-img-element": "off",
				"no-control-regex": "off",
				"react/refs": "off",
				"react/set-state-in-effect": "off",
				"react/purity": "off",
				"react/immutability": "off",
				"react/preserve-manual-memoization": "off",
				"react/static-components": "off",
				"react-hooks/exhaustive-deps": "off",
			},
			ignorePatterns: [
				".next/**",
				"node_modules/**",
				"data/**",
				"dist/**",
				"build/**",
				"next-env.d.ts",
				"_backup-*/**",
				"public/declare/bundles/**",
				"public/declare/library/**",
			],
		},
		baseline,
	),
);
