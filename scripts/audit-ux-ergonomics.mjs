import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";
import ts from "typescript";
import { measureIconRows } from "./icon-align-check.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const DEFAULT_ROUTES = [
	"/",
	"/curriculum",
	"/review",
	"/lesson?unit=words",
	"/listen",
	"/read",
	"/watch",
	"/speak",
	"/speak/freestyle",
	"/words",
	"/progress",
	"/milestones",
	"/mistakes",
	"/grammar",
	"/notes",
];

const BUILTIN_TAILWIND_THEME_VARS = new Set([
	"--default-transition-duration",
	"--default-transition-timing-function",
	"--ease-out",
	"--ease-in-out",
	"--ease-spring",
]);

const THIRD_PARTY_CSS_PREFIXES = ["pele", "cm-", "ProseMirror"];

export function parseAuditArgs(args) {
	const options = {
		routes: [...DEFAULT_ROUTES],
		themes: ["day", "night"],
		widths: [1280, 390],
		language: "slovak",
		chrome: process.env.CHROME_PATH,
		settleMs: 500,
		iconLimit: 0.5,
		staticOnly: false,
		asJson: false,
		outFile: "",
	};
	const positional = [];
	for (let index = 0; index < args.length; index += 1) {
		const argument = args[index];
		if (argument === "--routes") options.routes = (args[++index] ?? "").split(",").filter(Boolean);
		else if (argument === "--themes") options.themes = (args[++index] ?? "").split(",").filter(Boolean);
		else if (argument === "--widths")
			options.widths = (args[++index] ?? "").split(",").map(Number).filter(Number.isFinite);
		else if (argument === "--language") options.language = args[++index] ?? "slovak";
		else if (argument === "--chrome") options.chrome = args[++index];
		else if (argument === "--settle-ms") options.settleMs = Number(args[++index]);
		else if (argument === "--icon-limit") options.iconLimit = Number(args[++index]);
		else if (argument === "--static-only") options.staticOnly = true;
		else if (argument === "--json") options.asJson = true;
		else if (argument === "--out") options.outFile = args[++index] ?? "";
		else positional.push(argument);
	}
	return { baseUrl: positional[0] ?? "", options };
}

function findChrome(override) {
	const candidates = [
		override,
		"C:/Program Files/Google/Chrome/Application/chrome.exe",
		"C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
		"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
		"/usr/bin/google-chrome",
	].filter(Boolean);
	return candidates.find((candidate) => fs.existsSync(candidate));
}

function walkFiles(directory, extensions, collected = []) {
	if (!fs.existsSync(directory)) return collected;
	for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
		if (entry.name === "node_modules" || entry.name === ".next" || entry.name === ".git" || entry.name === "dist") {
			continue;
		}
		const fullPath = path.join(directory, entry.name);
		if (entry.isDirectory()) {
			walkFiles(fullPath, extensions, collected);
		} else if (extensions.some((extension) => entry.name.endsWith(extension))) {
			collected.push(fullPath);
		}
	}
	return collected;
}

function toPosixRelative(filePath) {
	return path.relative(ROOT, filePath).replaceAll("\\", "/");
}

function stripCssComments(source) {
	return source.replace(/\/\*[\s\S]*?\*\//g, "");
}

function extractCssSelectorsAndTokens(cssText) {
	const clean = stripCssComments(cssText);
	const classes = new Set();
	const declaredTokens = new Set();
	const themeTokens = new Set();
	const referencedTokens = new Set();

	const tokenReferenceRegex = /var\(\s*(--[a-zA-Z0-9_-]+)/g;
	for (const match of clean.matchAll(tokenReferenceRegex)) {
		referencedTokens.add(match[1]);
	}

	const themeBlockRegex = /@theme(?:\s+inline)?\s*\{([\s\S]*?)\}/g;
	for (const match of clean.matchAll(themeBlockRegex)) {
		for (const decl of match[1].matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)) {
			themeTokens.add(decl[1]);
		}
	}

	for (const decl of clean.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)) {
		declaredTokens.add(decl[1]);
	}

	const withoutKeyframes = clean.replace(/@keyframes\s+[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
	const blockSelectorRegex = /(^|[};])\s*([^{};@][^{};]*)\{/g;
	for (const match of withoutKeyframes.matchAll(blockSelectorRegex)) {
		const rawSelectorList = match[2].trim();
		if (!rawSelectorList || rawSelectorList.startsWith("from") || rawSelectorList.startsWith("to")) continue;
		for (const classMatch of rawSelectorList.matchAll(/\.([a-zA-Z_-][a-zA-Z0-9_-]*)/g)) {
			const className = classMatch[1];
			if (/^\d/.test(className)) continue;
			if (THIRD_PARTY_CSS_PREFIXES.some((prefix) => className.startsWith(prefix))) continue;
			classes.add(className);
		}
	}

	const utilityRegex = /@utility\s+([a-zA-Z_-][a-zA-Z0-9_-]*)/g;
	for (const match of clean.matchAll(utilityRegex)) {
		classes.add(match[1]);
	}

	return {
		classes: [...classes].sort(),
		declaredTokens: [...declaredTokens].sort(),
		themeTokens,
		referencedTokens,
	};
}

function escapeRegExp(value) {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isThemeTokenUsed(tokenName, sourceCorpus) {
	if (BUILTIN_TAILWIND_THEME_VARS.has(tokenName)) return true;
	const prefixes = [
		{
			prefix: "--color-",
			utilities: [
				"bg",
				"text",
				"border",
				"ring",
				"fill",
				"stroke",
				"decoration",
				"outline",
				"accent",
				"divide",
				"placeholder",
				"shadow",
				"caret",
				"from",
				"via",
				"to",
			],
		},
		{ prefix: "--text-", utilities: ["text"] },
		{ prefix: "--radius-", utilities: ["rounded", "rounded-t", "rounded-b", "rounded-l", "rounded-r"] },
		{ prefix: "--shadow-", utilities: ["shadow"] },
		{ prefix: "--font-", utilities: ["font"] },
		{ prefix: "--ease-", utilities: ["ease"] },
	];
	for (const mapping of prefixes) {
		if (!tokenName.startsWith(mapping.prefix)) continue;
		const suffix = tokenName.slice(mapping.prefix.length).replace(/--line-height$/, "");
		const pattern = new RegExp(
			`(?:^|[^a-zA-Z0-9_-])(?:${mapping.utilities.join("|")})-${escapeRegExp(suffix)}(?:[^a-zA-Z0-9_-]|$)`,
		);
		if (pattern.test(sourceCorpus)) return true;
	}
	return false;
}

export function auditCssAndFonts() {
	const globalsPath = path.join(ROOT, "app", "globals.css");
	const quietPath = path.join(ROOT, "app", "quiet.css");
	const fontPath = path.join(ROOT, "public", "fonts", "cmunbx.ttf");

	const globalsCss = fs.readFileSync(globalsPath, "utf-8");
	const quietCss = fs.readFileSync(quietPath, "utf-8");
	const pressPath = path.join(ROOT, "app", "press.css");
	const pressCss = fs.existsSync(pressPath) ? fs.readFileSync(pressPath, "utf-8") : "";

	const globalsBytes = Buffer.byteLength(globalsCss, "utf-8");
	const quietBytes = Buffer.byteLength(quietCss, "utf-8");
	const cmunbxExists = fs.existsSync(fontPath);
	const cmunbxBytes = cmunbxExists ? fs.statSync(fontPath).size : 0;

	const sourceDirs = ["app", "components", "lib", "src", "electron", "public"];
	const codeFiles = sourceDirs.flatMap((directory) =>
		walkFiles(path.join(ROOT, directory), [".ts", ".tsx", ".js", ".mjs", ".cjs", ".declare", ".html", ".svg"]),
	);
	const streamdownDir = path.join(ROOT, "node_modules", "streamdown", "dist");
	const streamdownFiles = fs.existsSync(streamdownDir)
		? fs
				.readdirSync(streamdownDir)
				.filter((name) => name.endsWith(".js"))
				.map((name) => path.join(streamdownDir, name))
		: [];
	const sourceCorpus = [...codeFiles, ...streamdownFiles]
		.map((filePath) => fs.readFileSync(filePath, "utf-8"))
		.join("\n");
	const allCss = `${globalsCss}\n${quietCss}\n${pressCss}`;

	const parsedGlobals = extractCssSelectorsAndTokens(globalsCss);
	const parsedQuiet = extractCssSelectorsAndTokens(quietCss);

	const allClasses = new Set([...parsedGlobals.classes, ...parsedQuiet.classes]);
	const allDeclaredTokens = new Set([...parsedGlobals.declaredTokens, ...parsedQuiet.declaredTokens]);
	const allThemeTokens = new Set([...parsedGlobals.themeTokens, ...parsedQuiet.themeTokens]);
	const allReferencedInCss = new Set([
		...parsedGlobals.referencedTokens,
		...parsedQuiet.referencedTokens,
		...[...stripCssComments(pressCss).matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/g)].map((match) => match[1]),
	]);

	const ignoredClasses = new Set([
		"dark",
		"h-dvh",
		"overflow-y-auto",
		"done",
		"next",
		"locked",
		"primary",
		"sec",
		"t",
		"ghost",
		"wide",
		"dim",
		"grey",
		"with-mins",
		"lab",
		"mins",
		"pct",
		"over",
		"target",
		"hotc",
		"hot",
		"ph",
		"gear",
		"v",
		"off",
		"k1",
		"k2",
		"m",
		"now",
		"lockline",
		"d",
		"c",
		"cb",
		"s",
		"e",
		"r",
		"ok",
		"miss",
		"main",
		"w",
		"arr",
		"n",
		"l",
		"on",
		"read",
		"visited",
		"current",
		"upcoming",
		"composer",
		"q-paper-0",
		"q-paper-1",
		"q-paper-2",
		"q-paper-3",
		"q-paper-4",
	]);

	const unusedClasses = [];
	for (const className of [...allClasses].sort()) {
		if (ignoredClasses.has(className)) continue;
		if (className.startsWith("q-wash-") && /q-wash-/.test(sourceCorpus)) continue;
		const pattern = new RegExp(`(?<![a-zA-Z0-9_-])${escapeRegExp(className)}(?![a-zA-Z0-9_-])`);
		if (!pattern.test(sourceCorpus)) {
			const inGlobals = parsedGlobals.classes.includes(className);
			const inQuiet = parsedQuiet.classes.includes(className);
			unusedClasses.push({
				className,
				file: inGlobals && inQuiet ? "app/globals.css, app/quiet.css" : inGlobals ? "app/globals.css" : "app/quiet.css",
			});
		}
	}

	const unusedTokens = [];
	for (const tokenName of [...allDeclaredTokens].sort()) {
		if (allReferencedInCss.has(tokenName)) continue;
		if (tokenName.startsWith("--q-paint-") && /--q-paint-/.test(sourceCorpus)) continue;
		const literalPattern = new RegExp(`(?<![a-zA-Z0-9_-])${escapeRegExp(tokenName)}(?![a-zA-Z0-9_-])`);
		if (literalPattern.test(sourceCorpus)) continue;
		if (allThemeTokens.has(tokenName) && isThemeTokenUsed(tokenName, sourceCorpus)) continue;
		if (tokenName.endsWith("--line-height")) {
			const baseToken = tokenName.slice(0, -13);
			if (allThemeTokens.has(baseToken) && isThemeTokenUsed(baseToken, sourceCorpus)) continue;
		}
		if (tokenName.startsWith("--pele-")) continue;
		const inGlobals = parsedGlobals.declaredTokens.includes(tokenName);
		const inQuiet = parsedQuiet.declaredTokens.includes(tokenName);
		unusedTokens.push({
			tokenName,
			file: inGlobals && inQuiet ? "app/globals.css, app/quiet.css" : inGlobals ? "app/globals.css" : "app/quiet.css",
		});
	}

	const cmunbxReferencedInCss = /cmunbx\.ttf|lanna-cmu/.test(stripCssComments(allCss));
	const lannaCmuUsedInFontRule = /font-family\s*:\s*[^;]*lanna-cmu|--font-[a-z-]+\s*:\s*[^;]*lanna-cmu/i.test(
		stripCssComments(allCss).replace(/@font-face\s*\{[\s\S]*?\}/g, ""),
	);
	const lannaCmuUsedInSource = /lanna-cmu|cmunbx\.ttf/.test(sourceCorpus);
	const cmunbxUnused = (cmunbxExists || cmunbxReferencedInCss) && !lannaCmuUsedInFontRule && !lannaCmuUsedInSource;

	return {
		bytes: {
			globalsCss: globalsBytes,
			quietCss: quietBytes,
			totalCustomCss: globalsBytes + quietBytes,
			cmunbxTtf: cmunbxBytes,
		},
		unusedClasses,
		unusedTokens,
		cmunbx: {
			exists: cmunbxExists,
			referencedInCss: cmunbxReferencedInCss,
			usedInStylesOrCode: lannaCmuUsedInFontRule || lannaCmuUsedInSource,
			unused: cmunbxUnused,
		},
	};
}

function nodeContainsPreventDefault(node) {
	let found = false;
	const visit = (current) => {
		if (found) return;
		if (
			ts.isCallExpression(current) &&
			ts.isPropertyAccessExpression(current.expression) &&
			current.expression.name.text === "preventDefault"
		) {
			found = true;
			return;
		}
		ts.forEachChild(current, visit);
	};
	visit(node);
	return found;
}

function getHandlerText(node, sourceFile) {
	return node.getText(sourceFile);
}

function resolveIdentifierInitializer(identifierName, sourceFile) {
	let found = null;
	const visit = (current) => {
		if (found) return;
		if (ts.isFunctionDeclaration(current) && current.name?.text === identifierName) {
			found = current;
			return;
		}
		if (
			ts.isVariableDeclaration(current) &&
			ts.isIdentifier(current.name) &&
			current.name.text === identifierName &&
			current.initializer
		) {
			if (ts.isArrowFunction(current.initializer) || ts.isFunctionExpression(current.initializer)) {
				found = current.initializer;
				return;
			}
			if (
				ts.isCallExpression(current.initializer) &&
				ts.isIdentifier(current.initializer.expression) &&
				current.initializer.expression.text === "useCallback" &&
				current.initializer.arguments[0]
			) {
				found = current.initializer.arguments[0];
				return;
			}
		}
		ts.forEachChild(current, visit);
	};
	visit(sourceFile);
	return found;
}

function extractPreventDefaultKeys(handlerText) {
	const keys = new Set();
	for (const match of handlerText.matchAll(/\.(?:key|code)\s*[!=]==?\s*["']([^"']+)["']/g)) {
		keys.add(match[1]);
	}
	for (const match of handlerText.matchAll(/case\s+["']([^"']+)["']\s*:/g)) {
		keys.add(match[1]);
	}
	return [...keys];
}

function isPureEscapeCloseHandler(handlerText, keys) {
	if (keys.length !== 1 || keys[0] !== "Escape") return false;
	return (
		/\.(?:key)\s*!==?\s*["']Escape["']/.test(handlerText) ||
		/if\s*\(\s*[a-zA-Z_$][\w$]*\.key\s*===?\s*["']Escape["']/.test(handlerText)
	);
}

function hasDeadKeyAndImeGuard(handlerText) {
	if (/belongsToLayoutAccent\s*\(/.test(handlerText)) return true;
	const hasComposing = /\.isComposing\b|keyCode\s*===?\s*229/.test(handlerText);
	const hasDead = /["']Dead["']/.test(handlerText);
	return hasComposing && hasDead;
}

function skipsTypingSurfaceBeforePreventDefault(handlerText) {
	return /isTypingSurface\s*\(|isTextField\s*\(|closest\s*\(\s*["'][^"']*input|tagName\s*===?\s*["'](?:INPUT|TEXTAREA)|instanceof\s+HTML(?:Input|TextArea)Element|isContentEditable/.test(
		handlerText,
	);
}

function onlyHandlesNonTextModifierShortcut(handlerText) {
	const callsPreventDefaultOnlyOnMetaCtrl =
		/(?:metaKey|ctrlKey)\b/.test(handlerText) &&
		!/\.key\s*===?\s*["'](?:Enter|Escape|Tab|Backspace|Delete| |Arrow|Dead)/.test(handlerText) &&
		!/\.key\.length\s*===?\s*1/.test(handlerText);
	return callsPreventDefaultOnlyOnMetaCtrl;
}

export function auditDeadKeyHandlers() {
	const targetDirs = [path.join(ROOT, "app"), path.join(ROOT, "components")];
	const files = targetDirs.flatMap((directory) => walkFiles(directory, [".ts", ".tsx"]));
	const entries = [];

	const typingTags = new Set(["input", "textarea", "Input", "Textarea"]);

	for (const filePath of files) {
		const sourceText = fs.readFileSync(filePath, "utf-8");
		if (!sourceText.includes("preventDefault")) continue;
		const sourceFile = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true);
		const relativePath = toPosixRelative(filePath);
		const seenLines = new Set();

		const recordHandler = (line, surface, surfaceType, handlerNode) => {
			const key = `${relativePath}:${line}`;
			if (seenLines.has(key)) return;
			if (!nodeContainsPreventDefault(handlerNode)) return;
			seenLines.add(key);

			const handlerText = getHandlerText(handlerNode, sourceFile);
			const keys = extractPreventDefaultKeys(handlerText);
			const guarded = hasDeadKeyAndImeGuard(handlerText);
			const skipsTyping = skipsTypingSurfaceBeforePreventDefault(handlerText);
			const modifierShortcutOnly = onlyHandlesNonTextModifierShortcut(handlerText);

			let needsGuard = false;
			let reason = "non-typing surface";

			if (surfaceType === "typing-element") {
				needsGuard = !guarded;
				reason = guarded ? "guarded" : "typing input/textarea keydown calls preventDefault without dead-key/IME guard";
			} else if (surfaceType === "global") {
				const pureEscapeOnly = isPureEscapeCloseHandler(handlerText, keys);
				const handlesEnterOrTabOrEscapeOrChar =
					keys.some(
						(keyName) =>
							["Enter", "Tab", "Escape", "Backspace", " ", "Space", "Backquote"].includes(keyName) ||
							keyName.startsWith("Arrow") ||
							keyName.length === 1,
					) || /key\.length\s*===?\s*1|Digit|Key/.test(handlerText);
				if (guarded) {
					reason = "guarded";
				} else if (modifierShortcutOnly) {
					reason = "modifier shortcut only";
				} else if (pureEscapeOnly) {
					reason = "Escape-only close handler (never intercepts dead keys or typed characters)";
				} else if (!skipsTyping || handlesEnterOrTabOrEscapeOrChar) {
					if (!skipsTyping) {
						needsGuard = true;
						reason = "global keydown calls preventDefault without dead-key/IME guard or typing-surface skip";
					} else {
						const preventDefaultBeforeSkip = (() => {
							const skipMatch =
								/isTypingSurface\s*\(|isTextField\s*\(|instanceof\s+HTML(?:Input|TextArea)Element|tagName\s*===?\s*["'](?:INPUT|TEXTAREA)|isContentEditable/.exec(
									handlerText,
								);
							const preventIndex = handlerText.indexOf("preventDefault");
							return skipMatch !== null && preventIndex >= 0 && preventIndex < skipMatch.index;
						})();
						if (preventDefaultBeforeSkip) {
							needsGuard = true;
							reason = "global keydown calls preventDefault before checking typing surface or dead-key/IME guard";
						} else {
							reason = "skips typing surfaces before preventDefault";
						}
					}
				}
			}

			entries.push({
				file: relativePath,
				line,
				surface,
				surfaceType,
				keys,
				hasGuard: guarded,
				status: needsGuard ? "violation" : "ok",
				reason,
			});
		};

		const visit = (node) => {
			if (ts.isJsxAttribute(node) && node.name.getText(sourceFile) === "onKeyDown" && node.initializer) {
				let parent = node.parent;
				while (parent && !ts.isJsxOpeningElement(parent) && !ts.isJsxSelfClosingElement(parent)) {
					parent = parent.parent;
				}
				const tagName = parent ? parent.tagName.getText(sourceFile) : "unknown";
				const isContentEditable =
					parent &&
					parent.attributes.properties.some(
						(property) => ts.isJsxAttribute(property) && property.name.getText(sourceFile) === "contentEditable",
					);
				const surfaceType = typingTags.has(tagName) || isContentEditable ? "typing-element" : "element";

				if (ts.isJsxExpression(node.initializer) && node.initializer.expression) {
					const expression = node.initializer.expression;
					let handlerNode = null;
					if (ts.isArrowFunction(expression) || ts.isFunctionExpression(expression)) {
						handlerNode = expression;
					} else if (ts.isIdentifier(expression)) {
						handlerNode = resolveIdentifierInitializer(expression.text, sourceFile);
					}
					if (handlerNode) {
						const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
						recordHandler(line, `<${tagName} onKeyDown>`, surfaceType, handlerNode);
					}
				}
			}

			if (
				ts.isCallExpression(node) &&
				ts.isPropertyAccessExpression(node.expression) &&
				node.expression.name.text === "addEventListener" &&
				node.arguments.length >= 2 &&
				ts.isStringLiteral(node.arguments[0]) &&
				node.arguments[0].text === "keydown"
			) {
				const targetText = node.expression.expression.getText(sourceFile);
				const handlerArg = node.arguments[1];
				let handlerNode = null;
				if (ts.isArrowFunction(handlerArg) || ts.isFunctionExpression(handlerArg)) {
					handlerNode = handlerArg;
				} else if (ts.isIdentifier(handlerArg)) {
					handlerNode = resolveIdentifierInitializer(handlerArg.text, sourceFile);
				}
				if (handlerNode) {
					const isGlobal = targetText === "window" || targetText === "document";
					const line = sourceFile.getLineAndCharacterOfPosition(handlerNode.getStart(sourceFile)).line + 1;
					recordHandler(
						line,
						`${targetText}.addEventListener("keydown")`,
						isGlobal ? "global" : "element",
						handlerNode,
					);
				}
			}

			if (
				ts.isPropertyAssignment(node) &&
				ts.isIdentifier(node.name) &&
				node.name.text === "handleKeyDown" &&
				(ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
			) {
				const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
				recordHandler(line, "editorProps.handleKeyDown", "typing-element", node.initializer);
			}

			ts.forEachChild(node, visit);
		};

		visit(sourceFile);
	}

	const violations = entries.filter((entry) => entry.status === "violation");
	return { entries, violations };
}

function measurePageErgonomics(routePath, themeName) {
	const canvas = document.createElement("canvas");
	canvas.width = 1;
	canvas.height = 1;
	const context2d = canvas.getContext("2d", { willReadFrequently: true });

	const parseColor = (cssColor) => {
		if (!cssColor || cssColor === "transparent" || cssColor === "none") return [0, 0, 0, 0];
		context2d.clearRect(0, 0, 1, 1);
		context2d.fillStyle = "rgba(0, 0, 0, 0)";
		context2d.fillStyle = cssColor;
		context2d.fillRect(0, 0, 1, 1);
		const data = context2d.getImageData(0, 0, 1, 1).data;
		return [data[0], data[1], data[2], data[3] / 255];
	};

	const compositeOver = (foreground, background) => {
		const alpha = foreground[3];
		if (alpha >= 0.999) return [foreground[0], foreground[1], foreground[2], 1];
		if (alpha <= 0.001) return background;
		return [
			foreground[0] * alpha + background[0] * (1 - alpha),
			foreground[1] * alpha + background[1] * (1 - alpha),
			foreground[2] * alpha + background[2] * (1 - alpha),
			1,
		];
	};

	const relativeLuminance = ([red, green, blue]) => {
		const linearize = (channel) => {
			const normalized = channel / 255;
			return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
		};
		return 0.2126 * linearize(red) + 0.7152 * linearize(green) + 0.0722 * linearize(blue);
	};

	const contrastRatio = (colorA, colorB) => {
		const lumA = relativeLuminance(colorA);
		const lumB = relativeLuminance(colorB);
		const lighter = Math.max(lumA, lumB);
		const darker = Math.min(lumA, lumB);
		return (lighter + 0.05) / (darker + 0.05);
	};

	const fallbackGround = themeName === "night" ? [16, 18, 20, 1] : [255, 255, 255, 1];

	const effectiveBackground = (element, excludeSelf = false) => {
		const chain = [];
		let cursor = excludeSelf ? element.parentElement : element;
		while (cursor) {
			chain.push(cursor);
			cursor = cursor.parentElement;
		}
		chain.reverse();
		let current = fallbackGround;
		for (const ancestor of chain) {
			const style = getComputedStyle(ancestor);
			const parsed = parseColor(style.backgroundColor);
			const opacity = Number.parseFloat(style.opacity);
			const effectiveAlpha = parsed[3] * (Number.isFinite(opacity) ? opacity : 1);
			if (effectiveAlpha > 0.001) {
				current = compositeOver([parsed[0], parsed[1], parsed[2], effectiveAlpha], current);
			}
		}
		return current;
	};

	const effectiveOpacity = (element) => {
		let opacity = 1;
		let cursor = element;
		while (cursor) {
			const value = Number.parseFloat(getComputedStyle(cursor).opacity);
			if (Number.isFinite(value)) opacity *= value;
			cursor = cursor.parentElement;
		}
		return opacity;
	};

	const describeElement = (element) => {
		const testId = element.getAttribute("data-testid");
		const ariaLabel = element.getAttribute("aria-label");
		const text = (element.textContent || "").trim().replace(/\s+/g, " ").slice(0, 36);
		const classList =
			typeof element.className === "string"
				? element.className.trim().split(/\s+/).filter(Boolean).slice(0, 3).join(".")
				: "";
		return `${element.tagName.toLowerCase()}${testId ? `[${testId}]` : classList ? `.${classList}` : ""}${ariaLabel ? `(${ariaLabel.slice(0, 24)})` : text ? ` "${text}"` : ""}`;
	};

	const isVisibleElement = (element) => {
		if (!(element instanceof HTMLElement)) return false;
		const rect = element.getBoundingClientRect();
		if (rect.width <= 1 || rect.height <= 1) return false;
		const style = getComputedStyle(element);
		if (style.display === "none" || style.visibility === "hidden") return false;
		if (effectiveOpacity(element) < 0.05) return false;
		if (element.closest("[aria-hidden='true']")) return false;
		if (
			typeof element.checkVisibility === "function" &&
			!element.checkVisibility({ visibilityProperty: true, opacityProperty: true })
		) {
			return false;
		}
		return true;
	};

	const isInsideDisabled = (element) =>
		Boolean(element.closest(":disabled, [aria-disabled='true'], [data-disabled='true']"));

	const overflowIssues = [];
	const clippedIssues = [];
	const touchTargetIssues = [];
	const fieldIssues = [];
	const contrastIssues = [];

	const doc = document.documentElement;
	const overflowPx = Math.round(doc.scrollWidth - doc.clientWidth);
	if (overflowPx > 1) {
		let offender = "";
		let worstRight = doc.clientWidth;
		for (const element of document.querySelectorAll("body *")) {
			if (!isVisibleElement(element)) continue;
			const rect = element.getBoundingClientRect();
			const style = getComputedStyle(element);
			if (style.position === "fixed") continue;
			if (rect.right > worstRight + 1) {
				worstRight = rect.right;
				offender = describeElement(element);
			}
		}
		overflowIssues.push({
			overflowPx,
			scrollWidth: doc.scrollWidth,
			clientWidth: doc.clientWidth,
			offender,
		});
	}

	const isMobile = window.innerWidth <= 480;
	const interactiveSelector =
		'a[href], button, input:not([type="hidden"]), textarea, select, [role="button"], [role="tab"], [role="switch"], summary';

	if (isMobile) {
		for (const element of document.querySelectorAll(interactiveSelector)) {
			if (!isVisibleElement(element)) continue;
			if (isInsideDisabled(element)) continue;
			const rect = element.getBoundingClientRect();
			const style = getComputedStyle(element);

			let insideHorizontalScroller = false;
			let clippedByAncestor = null;
			let ancestor = element.parentElement;
			while (ancestor && ancestor !== document.body) {
				const ancestorStyle = getComputedStyle(ancestor);
				if (ancestorStyle.overflowX === "auto" || ancestorStyle.overflowX === "scroll") {
					insideHorizontalScroller = true;
					break;
				}
				if (ancestorStyle.overflowX === "hidden" || ancestorStyle.overflowX === "clip") {
					const ancestorRect = ancestor.getBoundingClientRect();
					if (ancestorRect.width > 0 && (rect.right > ancestorRect.right + 2 || rect.left < ancestorRect.left - 2)) {
						clippedByAncestor = describeElement(ancestor);
						break;
					}
				}
				ancestor = ancestor.parentElement;
			}

			if (!insideHorizontalScroller) {
				if (rect.right > window.innerWidth + 1 || rect.left < -1) {
					clippedIssues.push({
						element: describeElement(element),
						left: Math.round(rect.left),
						right: Math.round(rect.right),
						viewportWidth: window.innerWidth,
					});
				} else if (clippedByAncestor) {
					clippedIssues.push({
						element: describeElement(element),
						clippedBy: clippedByAncestor,
						left: Math.round(rect.left),
						right: Math.round(rect.right),
					});
				}
			}

			const isInlineProseLink =
				element.tagName === "A" &&
				style.display === "inline" &&
				Boolean(element.closest("p, li, td, dd, blockquote, small, .lanna-prose, .q-needs"));
			if (isInlineProseLink) continue;

			let targetWidth = rect.width;
			let targetHeight = rect.height;
			if (element.tagName === "INPUT" && (element.type === "checkbox" || element.type === "radio")) {
				const label = element.closest("label");
				if (label) {
					const labelRect = label.getBoundingClientRect();
					targetWidth = Math.max(targetWidth, labelRect.width);
					targetHeight = Math.max(targetHeight, labelRect.height);
				}
			}

			if (targetWidth < 43.5 || targetHeight < 43.5) {
				touchTargetIssues.push({
					element: describeElement(element),
					width: Math.round(targetWidth),
					height: Math.round(targetHeight),
				});
			}
		}
	}

	for (const field of document.querySelectorAll("input.q-field, textarea.q-field")) {
		if (!isVisibleElement(field)) continue;
		const rect = field.getBoundingClientRect();
		const style = getComputedStyle(field);
		const padLeft = Number.parseFloat(style.paddingLeft) || 0;
		const padRight = Number.parseFloat(style.paddingRight) || 0;
		if (padLeft < 6 || padRight < 6) {
			fieldIssues.push({
				kind: "field-padding",
				element: describeElement(field),
				padLeft,
				padRight,
			});
		}
		const minHeight = isMobile ? 43.5 : 32;
		if (rect.height < minHeight) {
			fieldIssues.push({
				kind: "field-height",
				element: describeElement(field),
				height: Math.round(rect.height),
				minHeight: isMobile ? 44 : 32,
			});
		}
	}

	const seenContrastKeys = new Set();
	for (const element of document.querySelectorAll("body *")) {
		if (!isVisibleElement(element)) continue;
		if (isInsideDisabled(element)) continue;
		const style = getComputedStyle(element);
		if (style.pointerEvents === "none" && element.tagName === "SVG") continue;

		const hasDirectText = [...element.childNodes].some(
			(child) => child.nodeType === Node.TEXT_NODE && child.textContent.trim().length > 0,
		);
		if (hasDirectText) {
			const rect = element.getBoundingClientRect();
			if (rect.width > 1 && rect.height > 1 && style.color !== "transparent") {
				const bg = effectiveBackground(element, false);
				const fgRaw = parseColor(style.color);
				const opacity = effectiveOpacity(element);
				const fg = compositeOver([fgRaw[0], fgRaw[1], fgRaw[2], fgRaw[3] * opacity], bg);
				const ratio = contrastRatio(fg, bg);
				const fontSize = Number.parseFloat(style.fontSize) || 14;
				const fontWeight = Number.parseInt(style.fontWeight, 10) || 400;
				const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
				const required = isLarge ? 3.0 : 4.5;
				if (ratio < required - 0.02) {
					const desc = describeElement(element);
					const dedupeKey = `text:${desc}:${Math.round(ratio * 100)}`;
					if (!seenContrastKeys.has(dedupeKey)) {
						seenContrastKeys.add(dedupeKey);
						contrastIssues.push({
							kind: "text-contrast",
							element: desc,
							ratio: Math.round(ratio * 100) / 100,
							required,
							fontSize: Math.round(fontSize * 10) / 10,
							fontWeight,
							color: style.color,
							background: `rgb(${Math.round(bg[0])}, ${Math.round(bg[1])}, ${Math.round(bg[2])})`,
						});
					}
				}
			}
		}

		if (
			(element.tagName === "INPUT" || element.tagName === "TEXTAREA") &&
			element.getAttribute("placeholder") &&
			!element.value
		) {
			const placeholderStyle = getComputedStyle(element, "::placeholder");
			const bg = effectiveBackground(element, false);
			const fgRaw = parseColor(placeholderStyle.color);
			const fg = compositeOver([fgRaw[0], fgRaw[1], fgRaw[2], fgRaw[3] * effectiveOpacity(element)], bg);
			const ratio = contrastRatio(fg, bg);
			if (ratio < 4.48) {
				contrastIssues.push({
					kind: "placeholder-contrast",
					element: describeElement(element),
					ratio: Math.round(ratio * 100) / 100,
					required: 4.5,
					color: placeholderStyle.color,
					background: `rgb(${Math.round(bg[0])}, ${Math.round(bg[1])}, ${Math.round(bg[2])})`,
				});
			}
		}

		if (
			element.tagName === "INPUT" ||
			element.tagName === "TEXTAREA" ||
			element.tagName === "SELECT" ||
			element.getAttribute("role") === "switch" ||
			element.getAttribute("role") === "checkbox"
		) {
			if (element.tagName === "INPUT" && (element.type === "hidden" || element.type === "file")) continue;
			const measureBoundary = (candidate, parentBg) => {
				const candidateStyle = getComputedStyle(candidate);
				const candidateBg = effectiveBackground(candidate, false);
				let ratio = contrastRatio(candidateBg, parentBg);

				for (const borderSide of ["borderTopColor", "borderBottomColor", "borderLeftColor", "borderRightColor"]) {
					const widthProp = borderSide.replace("Color", "Width");
					if ((Number.parseFloat(candidateStyle[widthProp]) || 0) >= 0.5) {
						const borderColor = parseColor(candidateStyle[borderSide]);
						if (borderColor[3] > 0.05) {
							const composited = compositeOver(borderColor, parentBg);
							ratio = Math.max(ratio, contrastRatio(composited, parentBg));
						}
					}
				}

				if (candidateStyle.boxShadow && candidateStyle.boxShadow !== "none") {
					const colorMatches = candidateStyle.boxShadow.match(/(?:rgba?|oklab|oklch|color)\([^)]+\)/g) ?? [];
					for (const shadowColorText of colorMatches) {
						const shadowColor = parseColor(shadowColorText);
						if (shadowColor[3] > 0.05) {
							const composited = compositeOver(shadowColor, parentBg);
							ratio = Math.max(ratio, contrastRatio(composited, parentBg));
						}
					}
				}
				return ratio;
			};

			const parentBg = effectiveBackground(element, true);
			let bestRatio = measureBoundary(element, parentBg);

			if (bestRatio < 2.98 && (element.tagName === "INPUT" || element.tagName === "TEXTAREA")) {
				const wrapper = element.parentElement;
				if (
					wrapper &&
					(wrapper.classList.contains("q-write") ||
						wrapper.classList.contains("q-jump") ||
						wrapper.classList.contains("q-field"))
				) {
					bestRatio = Math.max(bestRatio, measureBoundary(wrapper, effectiveBackground(wrapper, true)));
				}
				if (bestRatio < 2.98 && (Number.parseFloat(style.fontSize) || 0) >= 24 && element.getAttribute("placeholder")) {
					const placeholderColor = parseColor(getComputedStyle(element, "::placeholder").color);
					const composited = compositeOver(placeholderColor, parentBg);
					bestRatio = Math.max(bestRatio, contrastRatio(composited, parentBg));
				}
			}

			if (bestRatio < 2.98 && element.getAttribute("role") === "switch") {
				const track = element.querySelector("span[aria-hidden='true']");
				if (track instanceof HTMLElement) {
					bestRatio = Math.max(bestRatio, measureBoundary(track, effectiveBackground(track, true)));
				}
			}

			if (bestRatio < 2.98) {
				contrastIssues.push({
					kind: "ui-contrast",
					element: describeElement(element),
					ratio: Math.round(bestRatio * 100) / 100,
					required: 3.0,
					background: `rgb(${Math.round(parentBg[0])}, ${Math.round(parentBg[1])}, ${Math.round(parentBg[2])})`,
				});
			}
		}
	}

	let cmunbxLoadedInDom = false;
	for (const fontFace of document.fonts) {
		if (/lanna-cmu/i.test(fontFace.family) && fontFace.status === "loaded") {
			cmunbxLoadedInDom = true;
		}
	}
	if (!cmunbxLoadedInDom) {
		for (const element of document.querySelectorAll("body *")) {
			if (/lanna-cmu/i.test(getComputedStyle(element).fontFamily)) {
				cmunbxLoadedInDom = true;
				break;
			}
		}
	}

	return {
		route: routePath,
		overflowIssues,
		clippedIssues,
		touchTargetIssues,
		fieldIssues,
		contrastIssues,
		cmunbxLoadedInDom,
	};
}

async function runRuntimeAudit(baseUrl, options) {
	const executablePath = findChrome(options.chrome);
	if (!executablePath) {
		throw new Error("no Chrome found: pass --chrome <path> or set CHROME_PATH");
	}

	const browser = await puppeteer.launch({ executablePath, headless: true });
	const page = await browser.newPage();

	const results = {
		overflow: [],
		clipped: [],
		touchTargets: [],
		fields: [],
		contrast: [],
		iconMisses: [],
		runtimeErrors: [],
		iconRowsMeasured: 0,
		cmunbxLoadedInDom: false,
	};

	let currentContext = "";
	page.on("pageerror", (error) => {
		results.runtimeErrors.push({ context: currentContext, kind: "pageerror", message: String(error) });
	});

	try {
		for (const route of options.routes) {
			for (const width of options.widths) {
				const isMobile = width < 600;
				await page.setViewport({
					width,
					height: isMobile ? 844 : 860,
					deviceScaleFactor: 2,
					isMobile,
					hasTouch: isMobile,
				});
				for (const theme of options.themes) {
					currentContext = `${route}:${theme}:${width}`;
					await page.setCookie(
						{ name: "lanna-theme", value: theme, url: baseUrl },
						{ name: "lanna-language", value: options.language, url: baseUrl },
					);
					await page.goto(new URL(route, baseUrl).href, { waitUntil: "domcontentloaded", timeout: 60000 });
					await page.evaluate((themeValue) => {
						const root = document.documentElement;
						root.dataset.theme = themeValue;
						root.classList.toggle("dark", themeValue === "night");
					}, theme);
					await new Promise((resolve) => setTimeout(resolve, options.settleMs));

					const measured = await page.evaluate(measurePageErgonomics, route, theme);
					if (measured.cmunbxLoadedInDom) results.cmunbxLoadedInDom = true;
					for (const issue of measured.overflowIssues) results.overflow.push({ context: currentContext, ...issue });
					for (const issue of measured.clippedIssues) results.clipped.push({ context: currentContext, ...issue });
					for (const issue of measured.touchTargetIssues)
						results.touchTargets.push({ context: currentContext, ...issue });
					for (const issue of measured.fieldIssues) results.fields.push({ context: currentContext, ...issue });
					for (const issue of measured.contrastIssues) results.contrast.push({ context: currentContext, ...issue });

					const iconRows = await page.evaluate(measureIconRows);
					results.iconRowsMeasured += iconRows.length;
					for (const row of iconRows) {
						if (Math.abs(row.offset) > options.iconLimit) {
							results.iconMisses.push({ context: currentContext, row: row.row, offset: row.offset });
						}
					}
				}
			}
		}
	} finally {
		await browser.close();
	}

	return results;
}

async function main() {
	const { baseUrl, options } = parseAuditArgs(process.argv.slice(2));
	if (!options.staticOnly && !baseUrl) {
		console.error(
			"usage: node scripts/audit-ux-ergonomics.mjs <baseUrl> [--routes /,/words] [--themes day,night] [--widths 1280,390] [--static-only] [--json]",
		);
		process.exit(1);
	}

	const deadKeys = auditDeadKeyHandlers();
	const cssAndFonts = auditCssAndFonts();
	const runtime = options.staticOnly ? null : await runRuntimeAudit(baseUrl, options);

	const totalViolations =
		deadKeys.violations.length +
		cssAndFonts.unusedClasses.length +
		cssAndFonts.unusedTokens.length +
		(cssAndFonts.cmunbx.unused ? 1 : 0) +
		(runtime
			? runtime.overflow.length +
				runtime.clipped.length +
				runtime.touchTargets.length +
				runtime.fields.length +
				runtime.contrast.length +
				runtime.iconMisses.length +
				runtime.runtimeErrors.length
			: 0);

	const report = {
		totalViolations,
		counts: {
			overflow: runtime?.overflow.length ?? 0,
			clipped: runtime?.clipped.length ?? 0,
			touchTargets: runtime?.touchTargets.length ?? 0,
			fields: runtime?.fields.length ?? 0,
			contrast: runtime?.contrast.length ?? 0,
			iconMisses: runtime?.iconMisses.length ?? 0,
			runtimeErrors: runtime?.runtimeErrors.length ?? 0,
			deadKeyViolations: deadKeys.violations.length,
			deadKeyHandlersAudited: deadKeys.entries.length,
			unusedCssClasses: cssAndFonts.unusedClasses.length,
			unusedCssTokens: cssAndFonts.unusedTokens.length,
			cmunbxUnused: cssAndFonts.cmunbx.unused ? 1 : 0,
		},
		cssAndFonts,
		deadKeys,
		runtime,
	};

	if (options.outFile) {
		fs.mkdirSync(path.dirname(path.resolve(options.outFile)), { recursive: true });
		fs.writeFileSync(options.outFile, `${JSON.stringify(report, null, 2)}\n`, "utf-8");
	}

	if (options.asJson) {
		console.log(JSON.stringify(report, null, 2));
	} else {
		console.log("=== UX Ergonomics, Dead-Keys, Contrast & CSS/Font Audit ===");
		console.log(
			`CSS bytes: globals.css=${cssAndFonts.bytes.globalsCss}, quiet.css=${cssAndFonts.bytes.quietCss}, total=${cssAndFonts.bytes.totalCustomCss}`,
		);
		console.log(
			`Font cmunbx.ttf: exists=${cssAndFonts.cmunbx.exists}, bytes=${cssAndFonts.bytes.cmunbxTtf}, referencedInCss=${cssAndFonts.cmunbx.referencedInCss}, used=${cssAndFonts.cmunbx.usedInStylesOrCode}, loadedInDom=${runtime?.cmunbxLoadedInDom ?? "n/a"}`,
		);
		console.log(
			`Static dead-key audit: ${deadKeys.entries.length} keydown+preventDefault handlers, ${deadKeys.violations.length} violation(s)`,
		);
		for (const item of deadKeys.violations) {
			console.log(
				`  [dead-key] ${item.file}:${item.line} ${item.surface} (${item.keys.join(",") || "any"}) - ${item.reason}`,
			);
		}
		console.log(`Unused CSS classes: ${cssAndFonts.unusedClasses.length}`);
		for (const item of cssAndFonts.unusedClasses.slice(0, 40)) {
			console.log(`  [css-class] .${item.className} (${item.file})`);
		}
		console.log(`Unused CSS tokens: ${cssAndFonts.unusedTokens.length}`);
		for (const item of cssAndFonts.unusedTokens.slice(0, 40)) {
			console.log(`  [css-token] ${item.tokenName} (${item.file})`);
		}
		if (runtime) {
			console.log(`Overflow (390px/1280px): ${runtime.overflow.length}`);
			for (const item of runtime.overflow) {
				console.log(`  [overflow] [${item.context}] +${item.overflowPx}px near ${item.offender}`);
			}
			console.log(`Clipped controls (390px): ${runtime.clipped.length}`);
			for (const item of runtime.clipped) {
				console.log(
					`  [clipped] [${item.context}] ${item.element} (L:${item.left}, R:${item.right}${item.clippedBy ? ` by ${item.clippedBy}` : ""})`,
				);
			}
			console.log(`Sub-44px touch targets (390px): ${runtime.touchTargets.length}`);
			for (const item of runtime.touchTargets.slice(0, 60)) {
				console.log(`  [touch] [${item.context}] ${item.element} (${item.width}x${item.height})`);
			}
			console.log(`.q-field issues: ${runtime.fields.length}`);
			for (const item of runtime.fields) {
				console.log(`  [field] [${item.context}] ${item.kind} ${item.element}`);
			}
			console.log(`Contrast violations: ${runtime.contrast.length}`);
			for (const item of runtime.contrast.slice(0, 60)) {
				console.log(
					`  [contrast] [${item.context}] ${item.kind} ${item.element} ratio=${item.ratio} (need ${item.required}) fg=${item.color ?? "n/a"} bg=${item.background}`,
				);
			}
			console.log(
				`Icon alignment: ${runtime.iconRowsMeasured} measured, ${runtime.iconMisses.length} over ${options.iconLimit}px`,
			);
			for (const item of runtime.iconMisses) {
				console.log(`  [icon] [${item.context}] ${item.offset}px ${item.row}`);
			}
			console.log(`Runtime errors: ${runtime.runtimeErrors.length}`);
			for (const item of runtime.runtimeErrors) {
				console.log(`  [runtime] [${item.context}] ${item.message}`);
			}
		}
		console.log(`\nTotal violations: ${totalViolations}`);
	}

	process.exit(totalViolations === 0 ? 0 : 1);
}

function isDirectExecution() {
	if (!process.argv[1]) return false;
	try {
		return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(path.resolve(process.argv[1]));
	} catch {
		return import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
	}
}

if (isDirectExecution()) {
	main().catch((error) => {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	});
}
