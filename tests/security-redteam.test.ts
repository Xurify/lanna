import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Readable } from "node:stream";
import * as zlib from "node:zlib";
import { after, afterEach, describe, it } from "node:test";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "lanna-redteam-"));
process.env.LANNA_DATA_DIR = path.join(TMP, "data");
fs.mkdirSync(process.env.LANNA_DATA_DIR, { recursive: true });
const OUTSIDE = path.join(TMP, "outside");
fs.mkdirSync(OUTSIDE, { recursive: true });
const SENTINEL = "sentinel-outside-the-data-folder";
fs.writeFileSync(path.join(OUTSIDE, "secret.png"), SENTINEL);
fs.writeFileSync(path.join(TMP, "secret.png"), SENTINEL);
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const { assertPublicUrl, isPublicAddress, safeFetch, safeFetchSeams, SafeFetchError } =
	await import("../src/agent/safe-fetch.ts");
type TransportRequest = import("../src/agent/safe-fetch.ts").TransportRequest;
type Transport = import("../src/agent/safe-fetch.ts").Transport;

const seams = { ...safeFetchSeams };
afterEach(() => Object.assign(safeFetchSeams, seams));

const PUBLIC = "93.184.216.34";

function replyWith(
	handler: (request: TransportRequest) => { status?: number; headers?: Record<string, string>; body?: Buffer | string },
): { transport: Transport; seen: TransportRequest[] } {
	const seen: TransportRequest[] = [];
	const transport: Transport = async (request) => {
		seen.push(request);
		const reply = handler(request);
		return {
			status: reply.status ?? 200,
			statusText: "",
			headers: new Headers(reply.headers ?? {}),
			body: reply.body === undefined ? null : Readable.from([Buffer.from(reply.body)]),
		};
	};
	return { transport, seen };
}

function publicDns(map: Record<string, string[]> = {}) {
	safeFetchSeams.resolve = async (host) => map[host] ?? [PUBLIC];
}

async function refused(input: string): Promise<void> {
	await assert.rejects(assertPublicUrl(input), SafeFetchError, `${input} should be refused`);
}

describe("SSRF: an address written another way is still the address", () => {
	const loopbackSpellings = [
		"http://2130706433/",
		"http://0x7f000001/",
		"http://0x7f.0x0.0x0.0x1/",
		"http://0177.0.0.1/",
		"http://017700000001/",
		"http://127.1/",
		"http://127.0.1/",
		"http://0/",
		"http://0.0.0.0/",
		"http://[::]/",
		"http://[::1]/",
		"http://[0:0:0:0:0:0:0:1]/",
		"http://[::ffff:127.0.0.1]/",
		"http://[::ffff:7f00:1]/",
		"http://[0:0:0:0:0:ffff:127.0.0.1]/",
		"http://[64:ff9b::127.0.0.1]/",
		"http://[::127.0.0.1]/",
		"http://[fe80::1%25eth0]/",
		"http://169.254.169.254/latest/meta-data/",
		"http://0xa9fea9fe/",
		"http://2852039166/",
		"http://[::ffff:169.254.169.254]/",
		"http://[::ffff:a9fe:a9fe]/",
		"http://100.100.100.200/",
		"http://[fd00:ec2::254]/",
	];
	for (const url of loopbackSpellings) it(`refuses ${url}`, () => refused(url));

	it("refuses the SIIT form ::ffff:0:a.b.c.d (RFC 6052 section 2.1)", async () => {
		assert.equal(isPublicAddress("::ffff:0:7f00:1"), false);
		assert.equal(isPublicAddress("::ffff:0:a9fe:a9fe"), false);
		await refused("http://[::ffff:0:127.0.0.1]/");
	});

	it("refuses the IPv6 documentation (3fff::/20) and SRv6 (5f00::/16) blocks", () => {
		assert.equal(isPublicAddress("3fff::1"), false);
		assert.equal(isPublicAddress("5f00::1"), false);
	});

	it("still lets real public IPv6 and IPv4 through", () => {
		assert.equal(isPublicAddress("2606:4700:4700::1111"), true);
		assert.equal(isPublicAddress("::ffff:93.184.216.34"), true);
		assert.equal(isPublicAddress("1.1.1.1"), true);
	});
});

describe("SSRF: names and schemes", () => {
	for (const url of [
		"file:///etc/passwd",
		"file://C:/Windows/win.ini",
		"gopher://example.com:70/_GET",
		"ftp://example.com/",
		"ws://example.com/",
		"data:text/html,<script>alert(1)</script>",
		"javascript:alert(1)",
		"blob:http://example.com/x",
		"dict://example.com:11211/",
		"http://localhost/",
		"http://LOCALHOST./",
		"http://api.localhost/",
		"http://ⓛⓞⓒⓐⓛⓗⓞⓢⓣ/",
		"http://metadata.google.internal/",
		"http://printer.local/",
		"http://router.lan/",
		"http://nas.home.arpa/",
		"http://intranet/",
		"http://example.com@127.0.0.1/",
		"http://user:pass@example.com/",
		"http://127.0.0.1\\@example.com/",
		"http://example.com:22/",
		"http://example.com:6379/",
		"https://example.com:8443/",
	]) {
		it(`refuses ${url}`, async () => {
			publicDns();
			await refused(url);
		});
	}

	it("reads the host after the fragment correctly (no user@ confusion)", async () => {
		publicDns();
		const { url } = await assertPublicUrl("http://example.com#@127.0.0.1/");
		assert.equal(url.hostname, "example.com");
	});

	it("refuses a public-looking name that resolves to a private address, even one of many", async () => {
		publicDns({ "127.0.0.1.nip.io": ["127.0.0.1"], "mixed.example": [PUBLIC, "10.0.0.5"] });
		await refused("http://127.0.0.1.nip.io/");
		await refused("http://mixed.example/");
	});

	it("connects only to the addresses it checked, so a second lookup cannot rebind the name", async () => {
		let lookups = 0;
		safeFetchSeams.resolve = async () => (lookups++ === 0 ? [PUBLIC] : ["127.0.0.1"]);
		const { transport, seen } = replyWith(() => ({ body: "ok" }));
		safeFetchSeams.transport = transport;
		await (await safeFetch("http://rebind.example/")).text();
		assert.equal(lookups, 1);
		assert.deepEqual(seen[0]!.addresses, [PUBLIC]);
	});
});

describe("SSRF: redirects", () => {
	const hops = [
		"http://169.254.169.254/latest/meta-data/iam/",
		"http://[::ffff:a9fe:a9fe]/",
		"http://0x7f000001:80/",
		"file:///etc/passwd",
		"gopher://127.0.0.1:6379/_FLUSHALL",
		"http://localhost/admin",
		"http://user@example.org/",
		"http://example.org:2375/containers/json",
	];
	for (const location of hops) {
		it(`refuses a redirect to ${location}`, async () => {
			publicDns();
			const { transport, seen } = replyWith(() => ({ status: 302, headers: { location } }));
			safeFetchSeams.transport = transport;
			await assert.rejects(safeFetch("http://example.com/start"), SafeFetchError);
			assert.equal(seen.length, 1);
		});
	}

	it("stops a redirect loop after five hops", async () => {
		publicDns();
		const { transport, seen } = replyWith(() => ({ status: 301, headers: { location: "/again" } }));
		safeFetchSeams.transport = transport;
		await assert.rejects(safeFetch("http://example.com/"), /too many redirects/);
		assert.equal(seen.length, 6);
	});

	it("does not carry credentials to another origin on a redirect", async () => {
		publicDns();
		const { transport, seen } = replyWith((request) =>
			request.url.hostname === "example.com"
				? { status: 302, headers: { location: "https://other.example/landing" } }
				: { body: "ok" },
		);
		safeFetchSeams.transport = transport;
		await (
			await safeFetch("http://example.com/", {
				headers: { authorization: "Bearer secret", cookie: "sid=1", "proxy-authorization": "x", accept: "text/html" },
			})
		).text();
		assert.equal(seen.length, 2);
		assert.equal(seen[1]!.headers.authorization, undefined);
		assert.equal(seen[1]!.headers.cookie, undefined);
		assert.equal(seen[1]!.headers["proxy-authorization"], undefined);
		assert.equal(seen[1]!.headers.accept, "text/html");
	});

	it("keeps credentials on a same-origin redirect", async () => {
		publicDns();
		const { transport, seen } = replyWith((request) =>
			request.url.pathname === "/a" ? { status: 302, headers: { location: "/b" } } : { body: "ok" },
		);
		safeFetchSeams.transport = transport;
		await (await safeFetch("http://example.com/a", { headers: { authorization: "Bearer secret" } })).text();
		assert.equal(seen[1]!.headers.authorization, "Bearer secret");
	});
});

describe("SSRF: oversized bodies", () => {
	it("refuses a declared length over the cap before reading it", async () => {
		publicDns();
		const { transport } = replyWith(() => ({ headers: { "content-length": String(10 * 1024 * 1024) }, body: "x" }));
		safeFetchSeams.transport = transport;
		await assert.rejects(safeFetch("http://example.com/", { maxBytes: 1024 }), /too large/);
	});

	it("cuts off a body that lies about its length", async () => {
		publicDns();
		const { transport } = replyWith(() => ({ headers: { "content-length": "10" }, body: Buffer.alloc(64 * 1024) }));
		safeFetchSeams.transport = transport;
		const response = await safeFetch("http://example.com/", { maxBytes: 1024 });
		await assert.rejects(response.arrayBuffer());
	});

	it("counts decoded bytes, so a gzip bomb stops at the cap", async () => {
		publicDns();
		const bomb = zlib.gzipSync(Buffer.alloc(8 * 1024 * 1024));
		assert.ok(bomb.length < 64 * 1024);
		const { transport } = replyWith(() => ({ headers: { "content-encoding": "gzip" }, body: bomb }));
		safeFetchSeams.transport = transport;
		const response = await safeFetch("http://example.com/", { maxBytes: 256 * 1024 });
		await assert.rejects(response.arrayBuffer());
	});

	it("refuses a content-encoding it cannot bound", async () => {
		publicDns();
		const { transport } = replyWith(() => ({ headers: { "content-encoding": "zstd" }, body: "x" }));
		safeFetchSeams.transport = transport;
		await assert.rejects(safeFetch("http://example.com/"), /unsupported content-encoding/);
	});
});

/** Every `<` in the markup opens a tag on the list, and no tag carries script, a handler or a link out. */
function assertInertSvg(markup: string, label: string): void {
	const allowed = new Set([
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
		"textpath",
		"marker",
		"clippath",
		"mask",
		"pattern",
		"lineargradient",
		"radialgradient",
		"stop",
		"filter",
		"feblend",
		"fecolormatrix",
		"fecomposite",
		"fedisplacementmap",
		"fedropshadow",
		"feflood",
		"fegaussianblur",
		"femerge",
		"femergenode",
		"femorphology",
		"feoffset",
		"feturbulence",
		"style",
	]);
	const tag = /<(\/?)([a-zA-Z][\w:.-]*)((?:[^<>"']|"[^"]*"|'[^']*')*)>/g;
	const stripped = markup.replace(tag, (_whole, _slash: string, name: string, attributes: string) => {
		assert.ok(allowed.has(name.toLowerCase()), `${label}: element <${name}> is not a drawing element`);
		for (const match of attributes.matchAll(/([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
			const attribute = match[1]!.toLowerCase();
			const value = (match[2] ?? match[3] ?? match[4] ?? "").replace(/&#x?[\da-f]+;?|&[a-z]+;|\s|\\/gi, "");
			assert.ok(!attribute.startsWith("on"), `${label}: <${name}> keeps the handler ${attribute}`);
			if (attribute === "href" || attribute === "xlink:href")
				assert.ok(value.startsWith("#"), `${label}: <${name}> links out to ${value}`);
			assert.ok(!/javascript:|vbscript:/i.test(value), `${label}: <${name} ${attribute}> runs script`);
			assert.ok(!/url\((?!['"]?#)/i.test(value), `${label}: <${name} ${attribute}> loads ${value}`);
		}
		return "";
	});
	assert.ok(!stripped.includes("<"), `${label}: a raw "<" survived outside a tag: ${stripped.slice(0, 120)}`);
}

const HOSTILE_SVG = [
	`<svg onload="alert(1)"><rect width="1" height="1"/></svg>`,
	`<svg><script>alert(1)</script><rect/></svg>`,
	`<svg><script href="data:,alert(1)"/></svg>`,
	`<svg><foreignObject><img src=x onerror=alert(1)></foreignObject></svg>`,
	`<svg><a href="javascript:alert(1)"><text>x</text></a></svg>`,
	`<svg><use href="https://evil.example/x.svg#a"/></svg>`,
	`<svg><use xlink:href="data:image/svg+xml;base64,PHN2Zz4="/></svg>`,
	`<svg><animate attributeName="href" to="javascript:alert(1)"/></svg>`,
	`<svg><set attributeName="onmouseover" to="alert(1)"/></svg>`,
	`<svg><rect style="background:url(https://evil.example/beacon)"/></svg>`,
	`<svg><rect fill="url(https://evil.example/p#x)"/></svg>`,
	`<svg><style>@import url(https://evil.example/x.css);</style></svg>`,
	`<svg><style>rect{background:url(//evil.example/b)}</style></svg>`,
	`<svg><rect style="width:expression(alert(1))"/></svg>`,
	`<svg><a href=" jav&#x09;ascript:alert(1)"><text>x</text></a></svg>`,
	`<svg><a href="&#106;avascript:alert(1)">x</a></svg>`,
	`<svg><text>&lt;img src=x onerror=alert(1)&gt;</text></svg>`,
	`<svg><text><![CDATA[</text><img src=x onerror=alert(1)>]]></text></svg>`,
	`<svg><!--<img src=x onerror=alert(1)>--><rect/></svg>`,
	`<svg><title><img src=x onerror=alert(1)></title></svg>`,
	`<svg><iframe srcdoc="<script>alert(1)</script>"></iframe></svg>`,
	`<svg><rect ONCLICK="alert(1)" OnMouseOver='alert(2)' onfocus=alert(3) /></svg>`,
	`<svg><rect/ onload=alert(1)></svg>`,
	`<svg><g><g><foreignObject><div><svg onload=alert(1)></svg></div></foreignObject></g></g><circle/></svg>`,
	`<svg><text>a < b <img src=x onerror=alert(1)></text></svg>`,
	`<svg><rect style="fill:u\\72l(https://evil.example)"/></svg>`,
	`<svg><math><mi xlink:href="javascript:alert(1)">x</mi></math></svg>`,
	`<svg><handler type="text/javascript">alert(1)</handler></svg>`,
	`<svg><image href="https://evil.example/track.png"/></svg>`,
	`<svg><feImage href="https://evil.example/x"/></svg>`,
];

describe("XSS: the shared SVG sanitizer", async () => {
	const { sanitizeSvgMarkup } = await import("../src/core/svg-sanitize.ts");
	for (const [index, payload] of HOSTILE_SVG.entries()) {
		it(`neutralizes payload ${index + 1}: ${payload.slice(0, 60)}`, () =>
			assertInertSvg(sanitizeSvgMarkup(payload), `payload ${index + 1}`));
	}

	it("keeps an ordinary chart drawing intact", () => {
		const chart = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" style="max-width:100%"><defs><marker id="m"><path d="M0 0L1 1" /></marker></defs><g font-size="16"><rect x="1" y="1" width="8" height="8" style="fill:#fff;stroke:#000" /><path d="M0 0L5 5" marker-end="url(#m)" /><use href="#m" /><text x="1" y="5" font-weight="600">A &amp; B &lt; C</text></g></svg>`;
		assert.equal(sanitizeSvgMarkup(chart), chart);
	});
});

describe("XSS: the Mermaid sinks (chat block and focus overlay)", async () => {
	const { renderMermaid } = await import("../components/mermaid-render.ts");
	const charts = [
		`graph TD\n  A["<img src=x onerror=alert(1)>"] --> B`,
		`graph TD\n  A["<script>alert(1)</script>"] --> B["</text><svg onload=alert(1)>"]`,
		`graph TD\n  A -->|"<a href=javascript:alert(1)>x</a>"| B`,
		`sequenceDiagram\n  Alice->>Bob: <iframe src=javascript:alert(1)>`,
		`graph TD\n  click A "javascript:alert(1)"\n  A --> B`,
		`graph TD\n  style A fill:url(https://evil.example/x)\n  A --> B`,
		`graph TD\n  classDef x fill:#f00,stroke:url(//evil.example)\n  A:::x --> B`,
		`%%{init: {"themeCSS": "@import url(https://evil.example)"}}%%\ngraph TD\n  A --> B`,
		`pie title <svg onload=alert(1)>\n  "<b onmouseover=alert(1)>" : 1`,
		`classDiagram\n  class A {\n    +<script>alert(1)</script> x\n  }`,
		`stateDiagram-v2\n  [*] --> S1: <foreignObject><img src=x onerror=alert(1)>`,
	];
	for (const [index, chart] of charts.entries()) {
		it(`renders chart ${index + 1} without anything that runs or loads`, async () => {
			let svg: string;
			try {
				svg = await renderMermaid(chart);
			} catch {
				return;
			}
			assertInertSvg(svg, `chart ${index + 1}`);
		});
	}
});

describe("XSS: the sketch figure and the quiet icons", async () => {
	const { parseSketch } = await import("../src/core/sketch.ts");
	const { ICON_PATHS } = await import("../components/quiet/icon-paths.ts");
	for (const [index, payload] of HOSTILE_SVG.entries()) {
		it(`sketch body for payload ${index + 1} is inert`, () => {
			const sketch = parseSketch(payload.replace("<svg", `<svg viewBox="0 0 10 10"`));
			if (sketch) assertInertSvg(sketch.body, `sketch ${index + 1}`);
		});
	}

	it("every built-in icon is plain drawing markup", () => {
		for (const [name, markup] of Object.entries(ICON_PATHS)) assertInertSvg(markup, `icon ${name}`);
	});
});

const HOST_HTML = fs.readFileSync(path.join(import.meta.dirname, "..", "public", "declare", "host.html"), "utf8");

type HostRun = {
	booted: string[];
	fetched: string[];
	posted: { message: unknown; target: string }[];
	listeners: ((e: unknown) => void)[];
};

async function runHost(options: { query: string; framed: boolean; opaque: boolean }): Promise<HostRun> {
	const scripts = [...HOST_HTML.matchAll(/<script(?: type="module")?>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
	const source = scripts.join("\n").replace(/await import\(/g, "await __import(");
	const run: HostRun = { booted: [], fetched: [], posted: [], listeners: [] };
	const origin = "http://127.0.0.1:3010";
	const location = new URL(`${origin}/declare/host.html${options.query}`);
	const parentWindow = { postMessage: (message: unknown, target: string) => run.posted.push({ message, target }) };
	const selfWindow: Record<string, unknown> = {
		origin: options.opaque ? "null" : origin,
		addEventListener: (_type: string, listener: (e: unknown) => void) => run.listeners.push(listener),
	};
	const parent = options.framed ? parentWindow : selfWindow;
	const element = { style: {}, firstElementChild: null, children: [] };
	const document = { getElementById: () => element, body: { style: {} }, fonts: undefined };
	const fetchStub = async (url: string) => {
		run.fetched.push(String(url));
		return new Response("{}", { status: 200 });
	};
	const importStub = async () => ({
		default: async ({ main }: { main: string }) => {
			run.booted.push(main);
			return { provide: () => {} };
		},
	});
	class MutationObserver {
		observe() {}
	}
	const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (
		...args: string[]
	) => (...values: unknown[]) => Promise<void>;
	const body = new AsyncFunction(
		"location",
		"self",
		"window",
		"parent",
		"document",
		"fetch",
		"__import",
		"MutationObserver",
		"requestAnimationFrame",
		source,
	);
	await body(location, selfWindow, selfWindow, parent, document, fetchStub, importStub, MutationObserver, () => 0);
	return run;
}

describe("XSS: the Declare widget host page", () => {
	const evil = encodeURIComponent("https://evil.example/p.declare");

	it("boots nothing when opened as a page of its own at Lanna's origin", async () => {
		const run = await runHost({
			query: `?w=${encodeURIComponent("/api/declare-widget/abc")}`,
			framed: false,
			opaque: false,
		});
		assert.deepEqual(run.booted, []);
		assert.deepEqual(run.fetched, []);
	});

	it("boots nothing when framed but not sandboxed (same origin)", async () => {
		const run = await runHost({
			query: `?w=${encodeURIComponent("/api/declare-widget/abc")}`,
			framed: true,
			opaque: false,
		});
		assert.deepEqual(run.booted, []);
	});

	it("refuses a program from another host, even inside the sandbox", async () => {
		const run = await runHost({ query: `?w=${evil}`, framed: true, opaque: true });
		assert.deepEqual(run.booted, []);
	});

	for (const w of [
		"//evil.example/p",
		"javascript:alert(1)",
		"data:text/plain,x",
		"/declare/../api/settings",
		"/api/declare-widget/../keys",
	]) {
		it(`refuses the program address ${w}`, async () => {
			const run = await runHost({ query: `?w=${encodeURIComponent(w)}`, framed: true, opaque: true });
			assert.deepEqual(run.booted, []);
		});
	}

	it("refuses drill data from another host", async () => {
		const run = await runHost({ query: `?k=quiz&d=${evil}`, framed: true, opaque: true });
		assert.deepEqual(run.fetched, []);
	});

	it("boots the chat's own widget inside the sandbox and talks only to Lanna's origin", async () => {
		const run = await runHost({
			query: `?w=${encodeURIComponent("/api/declare-widget/abc")}`,
			framed: true,
			opaque: true,
		});
		assert.deepEqual(run.booted, ["/api/declare-widget/abc"]);
		assert.ok(run.posted.length > 0);
		for (const post of run.posted) assert.equal(post.target, "http://127.0.0.1:3010");
	});

	it("loads a drill's data from the widget store", async () => {
		const run = await runHost({
			query: `?k=match&d=${encodeURIComponent("/api/declare-widget/def")}`,
			framed: true,
			opaque: true,
		});
		assert.deepEqual(run.fetched, ["/api/declare-widget/def"]);
		assert.deepEqual(run.booted, ["/declare/widgets/match.declare"]);
	});
});

describe("path traversal: learner images", async () => {
	const { GET } = await import("../app/api/learner-images/route.ts");
	const { learnerImageDir } = await import("../src/server/learner-images.ts");
	const dir = learnerImageDir();
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(path.join(dir, "notes-private.txt"), SENTINEL);
	fs.writeFileSync(path.join(dir, "lesson.pdf"), SENTINEL);
	fs.writeFileSync(path.join(dir, "photo-a1b2c3.png"), "PNG");
	let linked = false;
	try {
		fs.symlinkSync(path.join(OUTSIDE, "secret.png"), path.join(dir, "link-a1b2c3.png"));
		linked = true;
	} catch {}

	const ask = async (file: string) => {
		const response = await GET(new Request(`http://localhost/api/learner-images?file=${encodeURIComponent(file)}`));
		return { status: response.status, body: await response.text() };
	};

	for (const file of [
		"../../outside/secret.png",
		"..%2F..%2Foutside%2Fsecret.png",
		"..\\..\\outside\\secret.png",
		"/etc/passwd",
		"C:\\Windows\\win.ini",
		"secret.png\u0000.png",
		"..",
		".",
		"notes-private.txt",
		"lesson.pdf",
		"CON.png",
		"photo-a1b2c3.png:stream",
	]) {
		it(`does not serve ${JSON.stringify(file)}`, async () => {
			const { status, body } = await ask(file);
			assert.ok(status === 400 || status === 404, `answered ${status}`);
			assert.ok(!body.includes(SENTINEL));
		});
	}

	it("does not follow a link planted in the folder", { skip: !linked }, async () => {
		const { status, body } = await ask("link-a1b2c3.png");
		assert.equal(status, 404);
		assert.ok(!body.includes(SENTINEL));
	});

	it("still serves a picture the learner sent", async () => {
		const { status, body } = await ask("photo-a1b2c3.png");
		assert.equal(status, 200);
		assert.equal(body, "PNG");
	});
});

describe("path traversal: downloaded audio and note pictures", async () => {
	const audio = await import("../app/api/watch/audio/route.ts");
	const notes = await import("../app/api/notes/image/route.ts");
	for (const id of ["../../../outside/secret", "..%2Fsecret", "/etc/passwd", "a/../../b", "x".repeat(5000), "\u0000"]) {
		it(`watch audio refuses ${JSON.stringify(id).slice(0, 40)}`, async () => {
			for (const cover of ["", "&cover=1"]) {
				const response = await audio.GET(
					new Request(`http://localhost/api/watch/audio?id=${encodeURIComponent(id)}${cover}`),
				);
				assert.equal(response.status, 400);
			}
		});
		it(`note image refuses ${JSON.stringify(id).slice(0, 40)}`, async () => {
			const response = await notes.GET(new Request(`http://localhost/api/notes/image?f=${encodeURIComponent(id)}`));
			assert.equal(response.status, 404);
			assert.ok(!(await response.text()).includes(SENTINEL));
		});
	}
});

describe("path traversal: restoring a backup", async () => {
	const { pull, pullPlan } = await import("../src/server/cloud-backup.ts");
	const hostileKeys = [
		"../outside/planted.json",
		"../../planted.json",
		"profiles/sk/../../../planted.json",
		"/tmp/planted.json",
		"C:/planted.json",
		"C:\\planted.json",
		"..\\planted.json",
		"chats/\u0000.json",
		"",
		".",
	];
	const remote = [
		...hostileKeys.map((key) => ({ path: key, size: 1, md5: "x" })),
		{ path: "chats/ok.json", size: 2, md5: "y" },
	];

	it("leaves a key that climbs out of the data folder out of the plan", () => {
		const plan = pullPlan([], remote);
		assert.deepEqual(
			plan.download.map((file) => file.path),
			["chats/ok.json"],
		);
	});

	it("writes nothing outside the data folder even when handed a hostile key", async () => {
		const root = path.join(TMP, "restore", "data");
		fs.mkdirSync(root, { recursive: true });
		const bucket = {
			list: async () => remote,
			put: async () => {},
			get: async () => Buffer.from("planted"),
		};
		const done: string[] = [];
		const failed = await pull(root, bucket, remote, (file) => done.push(file.path));
		assert.deepEqual(done, ["chats/ok.json"]);
		assert.equal(failed.length, hostileKeys.length);
		assert.equal(fs.existsSync(path.join(TMP, "restore", "outside", "planted.json")), false);
		assert.equal(fs.existsSync(path.join(TMP, "restore", "planted.json")), false);
		assert.equal(fs.existsSync(path.join(TMP, "planted.json")), false);
		assert.equal(fs.readFileSync(path.join(root, "chats", "ok.json"), "utf8"), "planted");
	});
});

describe("auth: the public address cannot be talked into the tailnet rules", async () => {
	const { PROXY_SECRET_HEADER, decideAccess, publicModeFrom } = await import("../src/server/remote-access.ts");
	const HOST = "learn.example.com";
	const SECRET = "s".repeat(40);
	const ENV = { LANNA_PUBLIC_HOST: HOST, LANNA_PROXY_SECRET: SECRET };
	const decide = (
		headers: Record<string, string>,
		extra: { pathname?: string; method?: string; paired?: boolean } = {},
	) => {
		const all = new Headers(headers);
		return decideAccess({
			pathname: extra.pathname ?? "/",
			method: extra.method ?? "GET",
			host: all.get("host"),
			headers: all,
			enabled: true,
			desktopWindow: false,
			desktopApiOk: true,
			paired: extra.paired ?? false,
			publicMode: publicModeFrom(all, ENV),
		});
	};

	it("refuses a request through the public proxy that names a tailnet host", () => {
		const spoofed = {
			host: "pc.tail1234.ts.net",
			"x-forwarded-host": "pc.tail1234.ts.net",
			"x-forwarded-proto": "http",
			[PROXY_SECRET_HEADER]: SECRET,
		};
		assert.equal(decide(spoofed).action, "refuse");
		assert.equal(decide(spoofed, { pathname: "/pair" }).action, "refuse");
		assert.equal(decide(spoofed, { pathname: "/api/access/pair", method: "POST" }).action, "refuse");
	});

	it("refuses a proxied request that calls itself localhost", () => {
		const local = { host: "localhost:3010", "x-forwarded-proto": "https", [PROXY_SECRET_HEADER]: SECRET };
		assert.equal(decide(local).action, "refuse");
	});

	for (const wrong of ["", "s".repeat(39), "s".repeat(41), "S".repeat(40), `${"s".repeat(39)}t`]) {
		it(`refuses a proxy secret of ${JSON.stringify(wrong).slice(0, 12)}…`, () => {
			const headers = {
				host: HOST,
				"x-forwarded-host": HOST,
				"x-forwarded-proto": "https",
				[PROXY_SECRET_HEADER]: wrong,
			};
			assert.equal(decide(headers).action, "refuse");
		});
	}

	it("refuses a write from another origin even with a session", () => {
		const headers = {
			host: HOST,
			"x-forwarded-host": HOST,
			"x-forwarded-proto": "https",
			[PROXY_SECRET_HEADER]: SECRET,
		};
		for (const origin of [
			undefined,
			"null",
			`http://${HOST}`,
			`https://${HOST}.evil.example`,
			"https://evil.example",
		]) {
			const decision = decide(origin ? { ...headers, origin } : headers, {
				method: "POST",
				pathname: "/api/settings",
				paired: true,
			});
			assert.equal(decision.action, "refuse", `origin ${origin}`);
		}
	});

	it("still lets a paired phone on the tailnet in, with no proxy secret", () => {
		const phone = {
			host: "pc.tail1234.ts.net",
			"x-forwarded-host": "pc.tail1234.ts.net",
			"x-forwarded-proto": "https",
		};
		assert.equal(decide(phone).action, "pair");
		assert.equal(decide(phone, { paired: true }).action, "allow");
	});
});

describe("auth: this computer, without public mode", async () => {
	const { decideAccess } = await import("../src/server/remote-access.ts");
	const decide = (headers: Record<string, string>, enabled = false) => {
		const all = new Headers(headers);
		return decideAccess({
			pathname: "/api/settings",
			method: "GET",
			host: all.get("host"),
			headers: all,
			enabled,
			desktopWindow: false,
			desktopApiOk: true,
			paired: false,
			publicMode: null,
		});
	};

	it("passes the loopback request", () => assert.equal(decide({ host: "localhost:3010" }).action, "allow"));

	for (const host of [
		"localhost.evil.example",
		"127.0.0.1.nip.io",
		"evil.example",
		"[::ffff:7f00:1]:3010",
		"0.0.0.0:3010",
	]) {
		it(`does not treat Host ${host} as this computer`, () => assert.equal(decide({ host }).action, "refuse"));
	}

	for (const header of ["forwarded", "x-real-ip", "tailscale-user-login"]) {
		it(`does not treat a loopback Host with ${header} as this computer`, () =>
			assert.equal(decide({ host: "localhost:3010", [header]: "1.2.3.4" }).action, "refuse"));
	}

	it("does not take an x-forwarded-host that differs from a loopback Host", () =>
		assert.equal(decide({ host: "localhost:3010", "x-forwarded-host": "evil.example" }).action, "refuse"));
});

describe("auth: the cross-site write check in proxy.ts", async () => {
	const { NextRequest } = await import("next/server");
	const { proxy } = await import("../proxy.ts");
	for (const site of ["cross-site", "same-site"]) {
		it(`refuses a ${site} POST to the API`, async () => {
			const response = await proxy(
				new NextRequest("http://localhost:3010/api/settings", {
					method: "POST",
					headers: { host: "localhost:3010", "sec-fetch-site": site },
				}),
			);
			assert.equal(response.status, 403);
		});
	}
});

describe("brute force: sign-in and pairing", async () => {
	const { clientAddress } = await import("../src/server/remote-access.ts");
	const { LOGIN_LIMITS, emptyThrottle, reserveAttempt } = await import("../src/server/web-login-throttle.ts");
	const store = await import("../src/server/remote-access-store.ts");
	const { verifyPassword, hashPassword, SCRYPT_DEFAULT } = await import("../src/server/web-password.ts");

	it("reads only the last X-Forwarded-For entry, which the proxy wrote", () => {
		assert.equal(clientAddress(new Headers({ "x-forwarded-for": "6.6.6.6, 1.2.3.4" })), "1.2.3.4");
		assert.equal(clientAddress(new Headers({ "x-forwarded-for": `${"9".repeat(500)}` })).length, 64);
	});

	it("stops a guesser who rotates addresses at the global limit", () => {
		let state = emptyThrottle();
		let allowed = 0;
		for (let i = 0; i < LOGIN_LIMITS.globalTries + 20; i++) {
			const result = reserveAttempt(state, `10.0.${i >> 8}.${i & 255}`, 1_000_000 + i);
			state = result.state;
			if (result.allowed) allowed++;
		}
		assert.equal(allowed, LOGIN_LIMITS.globalTries);
	});

	it("locks one address after its tries", () => {
		let state = emptyThrottle();
		let allowed = 0;
		for (let i = 0; i < 20; i++) {
			const result = reserveAttempt(state, "1.2.3.4", 1_000_000 + i);
			state = result.state;
			if (result.allowed) allowed++;
		}
		assert.equal(allowed, LOGIN_LIMITS.perAddressTries);
	});

	it("retires the pairing code after five wrong guesses, so the right one no longer works", async () => {
		await store.enableRemoteAccess({ issueThisComputer: false });
		const created = await store.createPairingCode();
		assert.notEqual(created, "off");
		const { code } = created as { code: string };
		const wrong = code === "000000" ? "000001" : "000000";
		for (let i = 0; i < 5; i++) {
			const result = await store.redeemPairingCode({ code: wrong, name: "x" });
			assert.equal(result.ok, false);
		}
		const late = await store.redeemPairingCode({ code, name: "x" });
		assert.deepEqual(late, { ok: false, reason: "no-code" });
		await store.disableRemoteAccess();
	});

	it("compares passwords without throwing on a length mismatch", async () => {
		const record = await hashPassword("correct horse battery staple", SCRYPT_DEFAULT);
		assert.equal(await verifyPassword("", record), false);
		assert.equal(await verifyPassword("x".repeat(10_000), record), false);
		assert.equal(await verifyPassword("correct horse battery staple", record), true);
	});
});
