import { defineConfig, globalIgnores } from "eslint/config";
import nextPlugin from "@next/eslint-plugin-next";
import tsParser from "@typescript-eslint/parser";
import importPlugin from "eslint-plugin-import";

/**
 * ESLint with one job here: ENFORCE THE IMPORT LAW (the shell/core
 * architecture). Everything else stays out of the
 * way — this is not a style linter.
 *
 *   components/**  →  "@/src/core"  (the pure core barrel) — ONLY
 *   app/**         →  "@/src/core" + "@/src/server" (the server barrel) — ONLY
 *   app/api/**     →  "@/src/core" + any module under "@/src/server/" (direct,
 *                    so each route bundles only what it uses)
 *   src/core/**    →  never imports src/agent, src/server, src/store (pure
 *                    core: adapters implement core/ports.ts, never the reverse)
 *   src/agent/**   →  never imports src/server, src/store (dependencies —
 *                    the storage ports, the composition — arrive via
 *                    factories/closures from the turn runner)
 *
 * tests/ and scripts/ are internal — unrestricted.
 */

const importLaw = (appServerExcept, appMessage) => [
	"error",
	{
		zones: [
			{
				target: "./components",
				from: "./src",
				// NOTE: the plugin resolves `except` relative to the zone's `from` path.
				except: ["./core/index.ts", "./core/tutor.ts"],
				message: 'Browser shell imports ONLY the pure core barrel: `from "@/src/core"`.',
			},
			{
				target: "./app",
				from: "./src",
				except: ["./core/index.ts", "./core/tutor.ts", appServerExcept],
				message: appMessage,
			},
			{
				target: "./src/core",
				from: ["./src/agent", "./src/server", "./src/store"],
				message:
					"Pure core never imports IO layers (agent/server/store): adapters implement core/ports.ts, and the composition root (src/server/stores.ts) passes them in.",
			},
			{
				target: "./src/agent",
				from: ["./src/server", "./src/store"],
				message:
					"The agent layer receives its dependencies (storage ports via factories/closures) — it never imports the server layer or store adapters.",
			},
		],
	},
];

export default defineConfig([
	globalIgnores([
		".next/**",
		"node_modules/**",
		"data/**",
		"next-env.d.ts",
		"scripts/**",
		"electron/**",
		"tests/**",
		"dist/**",
		"_backup-*/**",
	]),
	{
		files: [
			"app/**/*.{js,mjs,ts,tsx}",
			"components/**/*.{js,mjs,ts,tsx}",
			"lib/**/*.{js,mjs,ts,tsx}",
			"proxy.ts",
			"instrumentation.ts",
		],
		languageOptions: {
			parser: tsParser,
			parserOptions: { ecmaVersion: "latest", sourceType: "module" },
		},
		plugins: { "@next/next": nextPlugin },
		rules: {
			...nextPlugin.configs.recommended.rules,
		},
	},
	{
		files: [
			"components/**/*.{js,mjs,ts,tsx}",
			"app/**/*.{js,mjs,ts,tsx}",
			"src/core/**/*.{js,mjs,ts,tsx}",
			"src/agent/**/*.{js,mjs,ts,tsx}",
		],
		languageOptions: {
			parser: tsParser,
			parserOptions: { ecmaVersion: "latest", sourceType: "module" },
		},
		plugins: { import: importPlugin },
		settings: {
			"import/resolver": { typescript: { alwaysTryTypes: true } },
		},
		rules: {
			"import/no-restricted-paths": importLaw(
				"./server/index.ts",
				"app/ (transport + server components) imports ONLY the barrels: `@/src/core` and `@/src/server`.",
			),
		},
	},
	{
		files: ["app/api/**/*.ts"],
		rules: {
			"import/no-restricted-paths": importLaw(
				"./server",
				"app/api route handlers import `@/src/core` and modules under `@/src/server/*`, never src/store or src/agent.",
			),
		},
	},
]);
