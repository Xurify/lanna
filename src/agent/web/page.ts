import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import TurndownService from "turndown";
import { safeFetch } from "../safe-fetch.ts";

const PAGE_LIMIT_MS = 25_000;
const PAGE_LIMIT_BYTES = 5 * 1024 * 1024;
const PDF_LIMIT_MS = 60_000;
const PDF_LIMIT_BYTES = 25 * 1024 * 1024;
const TEXT_LIMIT = 40_000;
const ARTICLE_CHARACTERS = 200;

// Some sites answer a request without a browser's User-Agent with 403.
const BROWSER =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

const markdown = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced" });

export type WebPage = { kind: "text"; text: string } | { kind: "pdf" };

export function webAddress(address: string): URL {
	const url = URL.parse(address);
	if (url?.protocol !== "https:" && url?.protocol !== "http:") throw new Error(`"${address}" is not a web address.`);
	return url;
}

async function get(url: URL, accept: string, limits: { timeoutMs: number; maxBytes: number }): Promise<Response> {
	const response = await safeFetch(url.href, {
		headers: { "User-Agent": BROWSER, Accept: accept, "Accept-Language": "en,*;q=0.5" },
		...limits,
	});
	if (!response.ok) throw new Error(`${url.hostname} answered ${response.status} ${response.statusText}`.trim());
	return response;
}

function articleIn(html: string): string | null {
	const { document } = parseHTML(html);
	const article = new Readability(document as unknown as Document).parse();
	const body = article?.content ? markdown.turndown(article.content).trim() : "";
	if (body.length < ARTICLE_CHARACTERS) return null;
	return article?.title ? `# ${article.title}\n\n${body}` : body;
}

// r.jina.ai runs a page's scripts and returns the text after a "Markdown Content:" line.
async function renderedText(url: URL): Promise<string | null> {
	const response = await safeFetch(`https://r.jina.ai/${url.href}`, {
		headers: { Accept: "text/markdown" },
		timeoutMs: PAGE_LIMIT_MS,
		maxBytes: PAGE_LIMIT_BYTES,
	}).catch(() => null);
	if (!response?.ok) return null;
	const [, text = ""] = (await response.text()).split("Markdown Content:");
	return text.trim().length < ARTICLE_CHARACTERS ? null : text.trim();
}

export async function readPage(address: string): Promise<WebPage> {
	const url = webAddress(address);
	const limits = { timeoutMs: PAGE_LIMIT_MS, maxBytes: PAGE_LIMIT_BYTES };
	const response = await get(url, "text/html,text/plain;q=0.9,*/*;q=0.5", limits);
	const type = response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
	if (type === "application/pdf") return { kind: "pdf" };
	if (/^(image|audio|video)\/|zip$|octet-stream$/.test(type))
		throw new Error(`This address is a ${type} file, not a page.`);
	const source = await response.text();
	const text = type.includes("html")
		? (articleIn(source) ?? (await renderedText(webAddress(response.url || url.href))))
		: source;
	if (!text) throw new Error("No article was found on this page.");
	const cut = text.length > TEXT_LIMIT ? `${text.slice(0, TEXT_LIMIT)}\n\n[Cut at ${TEXT_LIMIT} characters.]` : text;
	return { kind: "text", text: `Source: ${response.url || url.href} (HTTP ${response.status})\n\n${cut}` };
}

export async function downloadPdf(address: string): Promise<Uint8Array> {
	const url = webAddress(address);
	const limits = { timeoutMs: PDF_LIMIT_MS, maxBytes: PDF_LIMIT_BYTES };
	const response = await get(url, "application/pdf,*/*;q=0.5", limits);
	const bytes = new Uint8Array(await response.arrayBuffer());
	if (Buffer.from(bytes.subarray(0, 5)).toString("latin1") !== "%PDF-") throw new Error("This address is not a PDF.");
	return bytes;
}
