// Only two jobs: Next's own rules, and which layer may import which. Everything else is oxlint's.
//
//   components/   the pure core, through its barrel
//   app/          the core and the server, through their barrels
//   app/api/      the core barrel and any one server module, so a route loads only what it uses
//   src/core/     nothing that reads or writes: no agent, server or store
//   src/agent/    no server and no store; the turn runner hands it what it needs

import nextPlugin from "@next/eslint-plugin-next";
import typescriptParser from "@typescript-eslint/parser";
import { defineConfig, globalIgnores } from "eslint/config";
import importPlugin from "eslint-plugin-import";

const CODE = "**/*.{js,mjs,ts,tsx}";
const CORE = ["./core/index.ts", "./core/tutor.ts"];
const languageOptions = {
	parser: typescriptParser,
	parserOptions: { ecmaVersion: "latest", sourceType: "module" },
};

function layers(serverForApp, appMessage) {
	// "except" is relative to "from".
	const zones = [
		{ target: "./components", from: "./src", except: CORE, message: 'Import from "@/src/core".' },
		{ target: "./app", from: "./src", except: [...CORE, serverForApp], message: appMessage },
		{
			target: "./src/core",
			from: ["./src/agent", "./src/server", "./src/store"],
			message: "The core reads and writes nothing; pass it what it needs.",
		},
		{
			target: "./src/agent",
			from: ["./src/server", "./src/store"],
			message: "The agent gets its records and services from the turn runner.",
		},
	];
	return { "import/no-restricted-paths": ["error", { zones }] };
}

export default defineConfig([
	globalIgnores(["**/node_modules", ".next", "data", "dist", "electron", "scripts", "tests", "next-env.d.ts"]),
	{
		files: [`{app,components,lib}/${CODE}`, "proxy.ts", "instrumentation.ts"],
		languageOptions,
		plugins: { "@next/next": nextPlugin },
		rules: nextPlugin.configs.recommended.rules,
	},
	{
		files: [`{app,components,src/core,src/agent}/${CODE}`],
		languageOptions,
		plugins: { import: importPlugin },
		settings: { "import/resolver": { typescript: { alwaysTryTypes: true } } },
		rules: layers("./server/index.ts", 'Import from "@/src/core" or "@/src/server".'),
	},
	{
		files: ["app/api/**/*.ts"],
		rules: layers("./server", 'Import from "@/src/core" or a module in "@/src/server/".'),
	},
]);
