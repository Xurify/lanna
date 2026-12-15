import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";
import { measureIconRows } from "./icon-align-check.mjs";

export function parseVerifyArgs(args) {
	const options = {
		themes: ["day", "night"],
		widths: [1280, 390],
		languages: ["slovak"],
		chrome: process.env.CHROME_PATH,
		height: 0,
		reducedMotion: false,
		expandChapters: false,
		waitFor: "",
		click: "",
		checkIcons: false,
		checkLayout: false,
		noShots: false,
		iconLimit: 0.5,
		ignoreMissingAudio: true,
		resetBetweenShots: false,
		asJson: false,
		settleMs: 100,
	};
	const positional = [];
	for (let index = 0; index < args.length; index += 1) {
		const arg = args[index];
		if (arg === "--themes") options.themes = (args[++index] ?? "").split(",").filter(Boolean);
		else if (arg === "--widths") options.widths = (args[++index] ?? "").split(",").map(Number).filter(Number.isFinite);
		else if (arg === "--languages") options.languages = (args[++index] ?? "").split(",").filter(Boolean);
		else if (arg === "--chrome") options.chrome = args[++index];
		else if (arg === "--height") options.height = Number(args[++index]);
		else if (arg === "--settle-ms") options.settleMs = Number(args[++index]);
		else if (arg === "--reduced-motion") options.reducedMotion = true;
		else if (arg === "--expand-chapters") options.expandChapters = true;
		else if (arg === "--wait-for") options.waitFor = args[++index] ?? "";
		else if (arg === "--click") options.click = args[++index] ?? "";
		else if (arg === "--check-icons") options.checkIcons = true;
		else if (arg === "--check-layout") options.checkLayout = true;
		else if (arg === "--no-shots") options.noShots = true;
		else if (arg === "--icon-limit") options.iconLimit = Number(args[++index]);
		else if (arg === "--fail-on-missing-audio") options.ignoreMissingAudio = false;
		else if (arg === "--reset-between-shots") options.resetBetweenShots = true;
		else if (arg === "--json") options.asJson = true;
		else positional.push(arg);
	}
	const [baseUrl, outDir, ...shots] = positional;
	return { baseUrl, outDir, shots, options };
}

export function parseShotSpec(spec) {
	const separator = spec.indexOf("=");
	if (separator <= 0) throw new Error(`Invalid shot spec "${spec}": expected name=/route[@selector]`);
	const name = spec.slice(0, separator);
	const target = spec.slice(separator + 1);
	const atIndex = target.indexOf("@");
	const route = atIndex >= 0 ? target.slice(0, atIndex) : target;
	const selector = atIndex >= 0 ? target.slice(atIndex + 1) : "";
	if (/^[A-Za-z]:[/\\]/.test(route)) {
		throw new Error(`${name}: Git Bash rewrote the route to ${route}; set MSYS_NO_PATHCONV=1`);
	}
	return { name, route: route || "/", selector };
}

export function isIgnoredMissingAudio(text, url = "") {
	const combined = `${text} ${url}`;
	return /\/api\/audio|\/api\/tts|NotAllowedError|play\(\) failed|MEDIA_ERR_SRC_NOT_SUPPORTED/i.test(combined);
}

export function isIgnoredExternalAsset404(text, url = "") {
	if (!/status of 404|ERR_NAME_NOT_RESOLVED/i.test(text)) return false;
	return /^https:\/\/(?:i\.ytimg\.com|yt\d\.ggpht\.com|lh\d\.googleusercontent\.com)\//i.test(url);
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

async function expandCollapsedChapters(page) {
	await page.evaluate(() => {
		const buttons = document.querySelectorAll('button[aria-expanded="false"]');
		for (const button of buttons) {
			if (button instanceof HTMLElement) button.click();
		}
	});
}

function restoreSandboxSnapshotIfPresent() {
	const sandboxDir = process.env.LANNA_SANDBOX_DATA_DIR;
	if (!sandboxDir) return;
	const snapshotProfiles = path.join(sandboxDir, ".seed-snapshot", "profiles");
	if (!fs.existsSync(snapshotProfiles)) return;
	const liveProfiles = path.join(sandboxDir, "profiles");
	fs.rmSync(liveProfiles, { recursive: true, force: true });
	fs.cpSync(snapshotProfiles, liveProfiles, { recursive: true });
}

export function measurePageLayout(routePath) {
	const standaloneMobileRoutes = new Set(["/start", "/login", "/pair", "/alarm"]);
	const issues = [];
	const doc = document.documentElement;
	const overflowPx = Math.round(doc.scrollWidth - window.innerWidth);
	if (overflowPx > 1) {
		let offender = "";
		let worstRight = window.innerWidth;
		for (const element of document.querySelectorAll("body *")) {
			if (!(element instanceof HTMLElement)) continue;
			const rect = element.getBoundingClientRect();
			if (rect.width === 0 || rect.height === 0) continue;
			if (rect.right > worstRight + 1) {
				const style = getComputedStyle(element);
				if (style.position === "fixed" || style.visibility === "hidden" || style.display === "none") continue;
				worstRight = rect.right;
				const cls =
					typeof element.className === "string" ? element.className.trim().split(/\s+/).slice(0, 3).join(".") : "";
				offender = `${element.tagName.toLowerCase()}${cls ? `.${cls}` : ""}`;
			}
		}
		issues.push({
			kind: "overflow",
			message: `horizontal overflow of ${overflowPx}px (scrollWidth=${doc.scrollWidth}, innerWidth=${window.innerWidth})${offender ? ` near ${offender}` : ""}`,
		});
	}

	const coarse = window.matchMedia("(pointer: coarse)").matches;
	const tapSize = (element, box) => {
		const hit = window.getComputedStyle(element, "::after");
		const area = (side) => (hit.position === "absolute" ? parseFloat(hit[side]) || 0 : 0);
		return [Math.max(box.width, area("width")), Math.max(box.height, area("height"))];
	};
	const drawsBox = (element) => {
		const style = window.getComputedStyle(element);
		return (
			style.backgroundColor !== "rgba(0, 0, 0, 0)" || parseFloat(style.borderTopWidth) > 0 || style.boxShadow !== "none"
		);
	};
	const lineCount = (element) => {
		const range = document.createRange();
		range.selectNodeContents(element);
		return new Set([...range.getClientRects()].filter((box) => box.width).map((box) => Math.round(box.top))).size;
	};

	for (const row of document.querySelectorAll("[data-dialog-actions]")) {
		const rect = row.getBoundingClientRect();
		if (!rect.width || !rect.height) continue;
		const dialog = row.closest('[role="dialog"]')?.getBoundingClientRect();
		const buttons = [...row.querySelectorAll(":scope > button")].filter(
			(button) => button.getBoundingClientRect().width,
		);
		const first = buttons[0]?.getBoundingClientRect();
		for (const button of buttons) {
			const box = button.getBoundingClientRect();
			const name = button.textContent.trim();
			if (first && Math.abs(box.top - first.top) > 1) {
				issues.push({ kind: "dialog-wrap", message: `"${name}" wrapped below the other dialog actions` });
			}
			if (
				box.left < (dialog?.left ?? 0) - 1 ||
				box.right > (dialog?.right ?? window.innerWidth) + 1 ||
				box.bottom > window.innerHeight + 1 ||
				box.top < 0 ||
				button.scrollWidth > button.clientWidth + 1
			) {
				issues.push({ kind: "dialog-clip", message: `"${name}" does not fit in the visible dialog` });
			}
			const [hitWidth, hitHeight] = tapSize(button, box);
			if (coarse && (hitHeight < 43.5 || hitWidth < 43.5)) {
				issues.push({ kind: "dialog-target", message: `"${name}" is smaller than 44 × 44 px on touch` });
			}
		}
	}

	for (const group of document.querySelectorAll('[role="dialog"] .q-segc')) {
		if (!group.clientWidth) continue;
		if (group.scrollWidth > group.clientWidth + 1) {
			issues.push({ kind: "segment-overflow", message: "Dialog options extend beyond their row" });
		}
		for (const button of group.querySelectorAll("button")) {
			if (!button.clientWidth) continue;
			if ((!button.childElementCount && lineCount(button) > 1) || button.scrollWidth > button.clientWidth + 1) {
				issues.push({ kind: "segment-label", message: `"${button.textContent.trim()}" wraps or clips in its segment` });
			}
		}
	}

	if (coarse) {
		for (const control of document.querySelectorAll(".q-btn, .q-hit, .q-segc button, .q-cov-remove")) {
			if (control.closest("[data-dialog-actions]")) continue;
			const box = control.getBoundingClientRect();
			if (!box.width || !box.height) continue;
			const name = control.textContent.trim() || control.getAttribute("aria-label") || "button";
			const [hitWidth, hitHeight] = tapSize(control, box);
			if (hitWidth < 43.5 || hitHeight < 43.5) {
				issues.push({ kind: "touch-target", message: `"${name}" is smaller than 44 × 44 px on touch` });
			}
			const sizedOnEveryDevice =
				control.matches(".wide, .q-hero-go") ||
				/(^|\s)!?(min-)?h-(1[1-9]|[2-9]\d)(\s|$)/.test(control.getAttribute("class") ?? "");
			if (
				control.matches(".q-btn, .q-hit") &&
				drawsBox(control) &&
				!sizedOnEveryDevice &&
				box.height > 40.5 &&
				lineCount(control) <= 1
			) {
				issues.push({
					kind: "touch-thick",
					message: `"${name}" grows to ${Math.round(box.height)} px on touch; keep 36 px and let the tap area reach 44`,
				});
			}
		}
	}

	const player = document.querySelector('[data-testid="phrase-loop"]');
	const main = document.querySelector("main");
	if (player && main && main.getBoundingClientRect().bottom > player.getBoundingClientRect().top + 1) {
		issues.push({ kind: "player-overlap", message: "The repeat player covers the scrolling page" });
	}

	const fields = document.querySelectorAll("input.q-field, textarea.q-field");
	for (const field of fields) {
		if (!(field instanceof HTMLElement)) continue;
		const rect = field.getBoundingClientRect();
		if (rect.width === 0 || rect.height === 0) continue;
		const style = getComputedStyle(field);
		if (style.visibility === "hidden" || style.display === "none") continue;
		const padLeft = Number.parseFloat(style.paddingLeft) || 0;
		const padRight = Number.parseFloat(style.paddingRight) || 0;
		if (padLeft < 6 || padRight < 6) {
			issues.push({
				kind: "field-padding",
				message: `${field.tagName.toLowerCase()}.q-field has cramped horizontal padding (${padLeft}px / ${padRight}px)`,
			});
		}
		const minHeight = window.innerWidth <= 480 ? 40 : 32;
		if (rect.height < minHeight) {
			issues.push({
				kind: "field-height",
				message: `${field.tagName.toLowerCase()}.q-field height ${Math.round(rect.height)}px is below ${minHeight}px`,
			});
		}
	}

	for (const image of document.querySelectorAll("img")) {
		const rect = image.getBoundingClientRect();
		if (rect.width === 0 || rect.height === 0) continue;
		if (image.complete && image.naturalWidth === 0) {
			issues.push({ kind: "broken-image", message: `broken image: ${image.getAttribute("src") ?? "(no src)"}` });
		}
	}

	const normalizedRoute = routePath.split("?")[0] || "/";
	if (window.innerWidth <= 480 && !standaloneMobileRoutes.has(normalizedRoute)) {
		const escapeControls = document.querySelectorAll(
			'button[aria-label="Open sidebar"], button[aria-label="Close sidebar"], a[href="/"], button[aria-label*="Back" i], a[aria-label*="Back" i]',
		);
		let hasVisibleNav = false;
		for (const control of escapeControls) {
			const rect = control.getBoundingClientRect();
			if (rect.width > 0 && rect.height > 0) {
				hasVisibleNav = true;
				break;
			}
		}
		if (!hasVisibleNav) {
			issues.push({
				kind: "mobile-dead-end",
				message: `no visible navigation or back control found at ${window.innerWidth}px on ${normalizedRoute}`,
			});
		}
	}

	return issues;
}

async function waitForPageReady(page, settleMs) {
	await page.evaluate(async () => {
		if (document.fonts && "ready" in document.fonts) {
			await document.fonts.ready;
		}
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
	});
	if (settleMs > 0) {
		await new Promise((resolve) => setTimeout(resolve, settleMs));
	}
}

async function applyThemeInPlace(page, themeValue) {
	await page.evaluate(async (theme) => {
		const style = document.createElement("style");
		style.id = "__verify-ui-no-transition";
		style.textContent = "*, *::before, *::after { transition: none !important; }";
		document.head.appendChild(style);
		const root = document.documentElement;
		root.dataset.theme = theme;
		root.classList.toggle("dark", theme === "night");
		void root.offsetHeight;
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		style.remove();
	}, themeValue);
}

async function main() {
	const { baseUrl, outDir, shots, options } = parseVerifyArgs(process.argv.slice(2));
	if (!baseUrl || !outDir || shots.length === 0) {
		console.error(
			"usage: node scripts/verify-ui.mjs <baseUrl> <outDir> <name=/route[@selector]>... " +
				"[--languages slovak,russian,estonian] [--themes day,night] [--widths 1280,390] " +
				"[--expand-chapters] [--wait-for selector] [--click selector] [--reduced-motion] [--check-icons] [--check-layout] [--no-shots] [--json]",
		);
		process.exit(1);
	}

	const executablePath = findChrome(options.chrome);
	if (!executablePath) {
		console.error("no Chrome found: pass --chrome <path> or set CHROME_PATH");
		process.exit(1);
	}

	if (!options.noShots) fs.mkdirSync(outDir, { recursive: true });
	const parsedShots = shots.map(parseShotSpec);
	const browser = await puppeteer.launch({ executablePath, headless: true });
	const page = await browser.newPage();

	const written = [];
	const runtimeErrors = [];
	const iconMisses = [];
	const layoutIssues = [];
	let iconRowsMeasured = 0;
	let currentContext = "";
	let pendingIgnored404s = 0;

	page.on("pageerror", (error) => {
		runtimeErrors.push({ context: currentContext, kind: "pageerror", message: String(error) });
	});
	page.on("console", (message) => {
		if (message.type() !== "error") return;
		const text = message.text();
		const url = message.location()?.url ?? "";
		if (options.ignoreMissingAudio && isIgnoredMissingAudio(text, url)) return;
		if (isIgnoredExternalAsset404(text, url)) return;
		if (/status of 404/i.test(text) && pendingIgnored404s > 0) {
			pendingIgnored404s -= 1;
			return;
		}
		runtimeErrors.push({
			context: currentContext,
			kind: "console",
			message: url ? `${text} (${url})` : text,
		});
	});
	page.on("response", (response) => {
		const status = response.status();
		const url = response.url();
		if (
			status === 404 &&
			((options.ignoreMissingAudio && isIgnoredMissingAudio("", url)) ||
				isIgnoredExternalAsset404("status of 404", url))
		) {
			pendingIgnored404s += 1;
			return;
		}
		if (status >= 500) {
			runtimeErrors.push({
				context: currentContext,
				kind: "http",
				message: `${status} ${url}`,
			});
		}
	});

	if (options.reducedMotion) {
		await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
	}

	const multiLanguage = options.languages.length > 1;

	try {
		for (const language of options.languages) {
			for (const shot of parsedShots) {
				if (options.resetBetweenShots) restoreSandboxSnapshotIfPresent();
				for (const width of options.widths) {
					const isMobile = width < 600;
					await page.setViewport({
						width,
						height: options.height || (isMobile ? 844 : 860),
						deviceScaleFactor: 2,
						isMobile,
						hasTouch: isMobile,
					});
					let loadedOnWidth = false;
					let hasEmbeddedFrame = false;
					for (const theme of options.themes) {
						currentContext = `${language}:${shot.name}:${theme}:${width}`;
						await page.setCookie(
							{ name: "lanna-theme", value: theme, url: baseUrl },
							{ name: "lanna-language", value: language, url: baseUrl },
						);
						const canReusePage = loadedOnWidth && !options.click && !options.resetBetweenShots && !hasEmbeddedFrame;
						if (canReusePage) {
							await applyThemeInPlace(page, theme);
						} else {
							await page.goto(new URL(shot.route, baseUrl).href, { waitUntil: "domcontentloaded", timeout: 60000 });
							await page.evaluate((themeValue) => {
								const root = document.documentElement;
								root.dataset.theme = themeValue;
								root.classList.toggle("dark", themeValue === "night");
							}, theme);
							if (options.waitFor) {
								await page.waitForSelector(options.waitFor, { timeout: 15000 });
							}
							await waitForPageReady(page, options.settleMs);
							if (options.expandChapters) {
								await expandCollapsedChapters(page);
								await waitForPageReady(page, 100);
							}
							if (options.click) {
								await page.waitForSelector(options.click, { timeout: 10000 });
								await page.click(options.click);
								await waitForPageReady(page, options.settleMs);
							}
							hasEmbeddedFrame = await page.evaluate(() => document.querySelector("iframe") !== null);
							loadedOnWidth = true;
						}
						if (options.checkIcons) {
							const rows = await page.evaluate(measureIconRows);
							iconRowsMeasured += rows.length;
							for (const row of rows) {
								if (Math.abs(row.offset) > options.iconLimit) {
									iconMisses.push({ context: currentContext, row: row.row, offset: row.offset });
								}
							}
						}
						if (options.checkLayout) {
							const found = await page.evaluate(measurePageLayout, shot.route);
							for (const item of found) {
								layoutIssues.push({ context: currentContext, kind: item.kind, message: item.message });
							}
						}
						if (!options.noShots) {
							const prefix = multiLanguage ? `${shot.name}-${language}` : shot.name;
							const file = path.join(outDir, `${prefix}-${theme}-${width}.png`);
							const element = shot.selector ? await page.$(shot.selector) : null;
							if (shot.selector && !element) {
								throw new Error(`${currentContext}: selector "${shot.selector}" matched nothing`);
							}
							await (element ?? page).screenshot({ path: file });
							written.push(file);
						}
					}
				}
			}
		}
	} finally {
		await browser.close();
	}

	const summary = {
		written,
		runtimeErrors,
		iconRowsMeasured,
		iconMisses,
		layoutIssues,
	};

	if (options.asJson) {
		console.log(JSON.stringify(summary, null, 2));
	} else {
		for (const file of written) console.log(file);
		if (options.checkIcons) {
			console.log(`Icon alignment: ${iconRowsMeasured} measured, ${iconMisses.length} over ${options.iconLimit}px`);
			for (const miss of iconMisses) {
				console.error(`  [${miss.context}] ${miss.offset}px ${miss.row}`);
			}
		}
		if (options.checkLayout) {
			console.log(`Layout check: ${layoutIssues.length} issue(s)`);
			for (const item of layoutIssues) {
				console.error(`  [${item.context}] (${item.kind}) ${item.message}`);
			}
		}
		if (runtimeErrors.length > 0) {
			console.error(`\n${runtimeErrors.length} runtime error(s):`);
			for (const item of runtimeErrors) {
				console.error(`  [${item.context}] (${item.kind}) ${item.message}`);
			}
		}
	}

	const failed = runtimeErrors.length > 0 || iconMisses.length > 0 || layoutIssues.length > 0;
	process.exit(failed ? 1 : 0);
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
