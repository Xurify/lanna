// Inline SVG inserted with innerHTML can run script through event handlers and load resources through links and CSS.

const DRAWING_ELEMENTS = new Set(
	[
		"svg",
		"g",
		"defs",
		"symbol",
		"use",
		"title",
		"desc",
		"path",
		"rect",
		"circle",
		"ellipse",
		"line",
		"polyline",
		"polygon",
		"text",
		"tspan",
		"textPath",
		"marker",
		"clipPath",
		"mask",
		"pattern",
		"linearGradient",
		"radialGradient",
		"stop",
		"filter",
		"feBlend",
		"feColorMatrix",
		"feComposite",
		"feDisplacementMap",
		"feDropShadow",
		"feFlood",
		"feGaussianBlur",
		"feMerge",
		"feMergeNode",
		"feMorphology",
		"feOffset",
		"feTurbulence",
		"style",
	].map((name) => name.toLowerCase()),
);

const LINK_ATTRIBUTES = new Set(["href", "xlink:href"]);
const TOKEN =
	/<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<[?!][\s\S]*?(?:>|$)|<(\/?)([a-zA-Z][\w:.-]*)((?:[^<>"']|"[^"]*"|'[^']*')*)>/g;
const ATTRIBUTE = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

const NAMED_ENTITIES: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	colon: ":",
	tab: "\t",
	newline: "\n",
};

function decodeEntities(value: string): string {
	return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);?/gi, (whole, name: string) => {
		if (name[0] === "#") {
			const code = name[1] === "x" || name[1] === "X" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
			return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
		}
		return NAMED_ENTITIES[name.toLowerCase()] ?? whole;
	});
}

// Browsers decode HTML entities and CSS escapes, and ignore whitespace and control characters, before they interpret a value.
function normalized(value: string): string {
	return decodeEntities(value)
		.replace(/\\([\da-f]{1,6})\s?/gi, (_whole, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16) || 0xfffd))
		.replace(/\\/g, "")
		.replace(/[\u0000- \u007f-\u009f]+/g, "")
		.toLowerCase();
}

function cssLoadsResource(css: string): boolean {
	const flat = normalized(css).replace(/\/\*[\s\S]*?\*\//g, "");
	if (/@import|expression\(|javascript:|vbscript:|-moz-binding|behavior:/.test(flat)) return true;
	for (const match of flat.matchAll(/url\(([^)]*)\)?/g)) {
		const target = (match[1] ?? "").replace(/^["']|["']$/g, "");
		if (!target.startsWith("#")) return true;
	}
	for (const match of flat.matchAll(/image-set\(|image\(|src\(/g)) if (match) return true;
	return false;
}

function attributeAllowed(name: string, value: string): boolean {
	const lower = name.toLowerCase();
	if (lower.startsWith("on")) return false;
	if (LINK_ATTRIBUTES.has(lower)) return value.trim().startsWith("#");
	if (lower === "style") return !cssLoadsResource(value);
	const flat = normalized(value);
	if (/(?:java|vb)script:|data:text\/html/.test(flat)) return false;
	if (/url\(/.test(flat)) return !cssLoadsResource(value);
	return true;
}

function cleanTag(name: string, rawAttributes: string, selfClosing: boolean): string {
	const kept: string[] = [];
	for (const match of rawAttributes.matchAll(ATTRIBUTE)) {
		const attribute = match[1]!;
		const value = match[2] ?? match[3] ?? match[4];
		if (value === undefined) {
			if (!attribute.toLowerCase().startsWith("on")) kept.push(attribute);
			continue;
		}
		if (!attributeAllowed(attribute, value)) continue;
		kept.push(`${attribute}="${value.replace(/"/g, "&quot;").replace(/</g, "&lt;")}"`);
	}
	return `<${name}${kept.length > 0 ? ` ${kept.join(" ")}` : ""}${selfClosing ? " />" : ">"}`;
}

function escapeText(text: string): string {
	return text.replace(/</g, "&lt;");
}

export function sanitizeSvgMarkup(markup: string): string {
	const out: string[] = [];
	let skipDepth = 0;
	let insideStyle = 0;
	let last = 0;
	for (const match of markup.matchAll(TOKEN)) {
		const text = markup.slice(last, match.index);
		last = match.index + match[0].length;
		if (skipDepth === 0 && text) out.push(insideStyle > 0 && cssLoadsResource(text) ? "" : escapeText(text));
		const name = match[2];
		if (name === undefined) continue;
		const closing = match[1] === "/";
		const attributes = match[3] ?? "";
		const selfClosing = !closing && /\/\s*$/.test(attributes);
		const lower = name.toLowerCase();
		if (skipDepth > 0) {
			if (closing) skipDepth--;
			else if (!selfClosing) skipDepth++;
			continue;
		}
		if (!DRAWING_ELEMENTS.has(lower)) {
			if (!closing && !selfClosing) skipDepth = 1;
			continue;
		}
		if (closing) {
			if (lower === "style" && insideStyle > 0) insideStyle--;
			out.push(`</${name}>`);
			continue;
		}
		if (lower === "style" && !selfClosing) insideStyle++;
		out.push(cleanTag(name, attributes.replace(/\/\s*$/, ""), selfClosing));
	}
	const tail = markup.slice(last);
	if (skipDepth === 0 && tail) out.push(escapeText(tail));
	return out.join("");
}
