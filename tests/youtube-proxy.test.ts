import assert from "node:assert/strict";
import * as http from "node:http";
import * as net from "node:net";
import type { AddressInfo } from "node:net";
import * as zlib from "node:zlib";
import { describe, it } from "node:test";
import { ytDlpAudioArgs, ytDlpCaptionArgs, ytDlpTikTokArgs } from "../src/server/watch-transcribe.ts";
import {
	parseYouTubeProxy,
	youtubeFetch,
	youtubeProxySecrets,
	youtubeProxyUrl,
	ytDlpProxyArgs,
} from "../src/server/youtube-proxy.ts";

describe("LANNA_YOUTUBE_PROXY configuration", () => {
	it("is off by default when unset or blank", () => {
		assert.equal(parseYouTubeProxy({}), null);
		assert.equal(youtubeProxyUrl({ LANNA_YOUTUBE_PROXY: "   " }), null);
		assert.deepEqual(ytDlpProxyArgs({}), []);
		assert.deepEqual(youtubeProxySecrets({}), []);
	});

	it("accepts http, https, socks5 and socks5h URLs with or without credentials", () => {
		const httpProxy = parseYouTubeProxy({ LANNA_YOUTUBE_PROXY: "http://nas.tail1234.ts.net:8888" });
		assert.equal(httpProxy?.protocol, "http:");
		assert.equal(httpProxy?.hostname, "nas.tail1234.ts.net");
		assert.equal(httpProxy?.port, 8888);
		assert.equal(httpProxy?.username, "");
		assert.equal(httpProxy?.password, "");

		const socksProxy = parseYouTubeProxy({
			LANNA_YOUTUBE_PROXY: "socks5h://relay:top-secret-pw@100.64.0.10:1080",
		});
		assert.equal(socksProxy?.protocol, "socks5h:");
		assert.equal(socksProxy?.hostname, "100.64.0.10");
		assert.equal(socksProxy?.port, 1080);
		assert.equal(socksProxy?.username, "relay");
		assert.equal(socksProxy?.password, "top-secret-pw");
		assert.deepEqual(ytDlpProxyArgs({ LANNA_YOUTUBE_PROXY: "socks5h://100.64.0.10:1080" }), [
			"--proxy",
			"socks5h://100.64.0.10:1080",
		]);
	});

	it("rejects unsupported schemes or malformed URLs without echoing credentials", () => {
		for (const bad of [
			"not-a-url",
			"ftp://user:supersecretpassword@nas.ts.net:21",
			"file:///etc/passwd",
			"http://user:supersecretpassword@:8888",
		]) {
			assert.throws(
				() => parseYouTubeProxy({ LANNA_YOUTUBE_PROXY: bad }),
				(error) => error instanceof Error && !error.message.includes("supersecretpassword"),
				bad,
			);
		}
	});

	it("exposes credentials to secret redaction without flagging credential-free URLs", () => {
		assert.deepEqual(youtubeProxySecrets({ LANNA_YOUTUBE_PROXY: "http://100.64.0.10:8888" }), []);
		const secrets = youtubeProxySecrets({
			LANNA_YOUTUBE_PROXY: "http://relay:my%20secret%21pw@100.64.0.10:8888",
		});
		assert.ok(secrets.includes("http://relay:my%20secret%21pw@100.64.0.10:8888"));
		assert.ok(secrets.includes("my%20secret%21pw"));
		assert.ok(secrets.includes("my secret!pw"));
	});
});

async function startOriginServer(): Promise<{
	port: number;
	close: () => Promise<void>;
}> {
	const server = http.createServer((request, response) => {
		if (request.url === "/gzip") {
			response.writeHead(200, { "content-type": "text/plain", "content-encoding": "gzip" });
			response.end(zlib.gzipSync("compressed-youtube-body"));
			return;
		}
		const chunks: Buffer[] = [];
		request.on("data", (chunk: Buffer) => chunks.push(chunk));
		request.on("end", () => {
			response.writeHead(200, { "content-type": "application/json" });
			response.end(
				JSON.stringify({
					method: request.method,
					url: request.url,
					host: request.headers.host,
					body: Buffer.concat(chunks).toString("utf8"),
				}),
			);
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	return {
		port: (server.address() as AddressInfo).port,
		close: () => new Promise<void>((resolve) => server.close(() => resolve())),
	};
}

async function startHttpProxy(expectedAuth?: string): Promise<{
	port: number;
	seenPaths: string[];
	close: () => Promise<void>;
}> {
	const seenPaths: string[] = [];
	const server = http.createServer((request, response) => {
		if (expectedAuth && request.headers["proxy-authorization"] !== expectedAuth) {
			response.writeHead(407).end("Proxy Authentication Required");
			return;
		}
		seenPaths.push(request.url ?? "");
		const target = new URL(request.url ?? "");
		const upstream = http.request(
			{
				host: target.hostname,
				port: target.port || 80,
				method: request.method,
				path: `${target.pathname}${target.search}`,
				headers: { host: target.host },
			},
			(upstreamResponse) => {
				response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers);
				upstreamResponse.pipe(response);
			},
		);
		upstream.on("error", () => response.writeHead(502).end());
		request.pipe(upstream);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	return {
		port: (server.address() as AddressInfo).port,
		seenPaths,
		close: () => new Promise<void>((resolve) => server.close(() => resolve())),
	};
}

async function startSocks5Proxy(options: {
	username?: string;
	password?: string;
	targetHostMap: Record<string, string>;
}): Promise<{
	port: number;
	seenTargets: string[];
	close: () => Promise<void>;
}> {
	const seenTargets: string[] = [];
	const server = net.createServer((client) => {
		let stage: "greeting" | "auth" | "connect" | "pipe" = "greeting";
		let buffer = Buffer.alloc(0);
		let upstream: net.Socket | null = null;

		const handle = () => {
			while (stage !== "pipe") {
				if (stage === "greeting") {
					if (buffer.length < 2) return;
					const methodCount = buffer[1]!;
					if (buffer.length < 2 + methodCount) return;
					const methods = [...buffer.subarray(2, 2 + methodCount)];
					buffer = buffer.subarray(2 + methodCount);
					if (options.username !== undefined) {
						if (!methods.includes(0x02)) {
							client.end(Buffer.from([0x05, 0xff]));
							return;
						}
						client.write(Buffer.from([0x05, 0x02]));
						stage = "auth";
					} else {
						client.write(Buffer.from([0x05, 0x00]));
						stage = "connect";
					}
				} else if (stage === "auth") {
					if (buffer.length < 2) return;
					const userLen = buffer[1]!;
					if (buffer.length < 3 + userLen) return;
					const passLen = buffer[2 + userLen]!;
					if (buffer.length < 3 + userLen + passLen) return;
					const user = buffer.subarray(2, 2 + userLen).toString("utf8");
					const pass = buffer.subarray(3 + userLen, 3 + userLen + passLen).toString("utf8");
					buffer = buffer.subarray(3 + userLen + passLen);
					if (user === options.username && pass === options.password) {
						client.write(Buffer.from([0x01, 0x00]));
						stage = "connect";
					} else {
						client.end(Buffer.from([0x01, 0x01]));
						return;
					}
				} else if (stage === "connect") {
					if (buffer.length < 5) return;
					const atyp = buffer[3]!;
					if (atyp !== 0x03) {
						client.end(Buffer.from([0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
						return;
					}
					const hostLen = buffer[4]!;
					if (buffer.length < 7 + hostLen) return;
					const host = buffer.subarray(5, 5 + hostLen).toString("utf8");
					const port = buffer.readUInt16BE(5 + hostLen);
					buffer = buffer.subarray(7 + hostLen);
					seenTargets.push(`${host}:${port}`);
					const resolved = options.targetHostMap[host] ?? host;
					stage = "pipe";
					upstream = net.connect({ host: resolved, port }, () => {
						client.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0]));
						if (buffer.length > 0) upstream!.write(buffer);
						buffer = Buffer.alloc(0);
						client.pipe(upstream!);
						upstream!.pipe(client);
					});
					upstream.on("error", () => {
						client.end(Buffer.from([0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
					});
					return;
				}
			}
		};

		client.on("data", (chunk: Buffer) => {
			if (stage === "pipe") return;
			buffer = Buffer.concat([buffer, chunk]);
			handle();
		});
		client.on("error", () => upstream?.destroy());
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	return {
		port: (server.address() as AddressInfo).port,
		seenTargets,
		close: () => new Promise<void>((resolve) => server.close(() => resolve())),
	};
}

describe("youtubeFetch through local relays", () => {
	it("routes HTTP requests through an HTTP proxy with Basic auth and decodes gzip", async () => {
		const origin = await startOriginServer();
		const expectedAuth = `Basic ${Buffer.from("relay:secret-pass").toString("base64")}`;
		const proxy = await startHttpProxy(expectedAuth);
		try {
			const env = { LANNA_YOUTUBE_PROXY: `http://relay:secret-pass@127.0.0.1:${proxy.port}` };
			const response = await youtubeFetch(
				`http://127.0.0.1:${origin.port}/youtubei/v1/player`,
				{ method: "POST", headers: { "content-type": "application/json" }, body: '{"videoId":"abc"}' },
				env,
			);
			assert.equal(response.status, 200);
			const payload = (await response.json()) as { method: string; url: string; body: string };
			assert.equal(payload.method, "POST");
			assert.equal(payload.url, "/youtubei/v1/player");
			assert.equal(payload.body, '{"videoId":"abc"}');
			assert.equal(proxy.seenPaths.length, 1);

			const compressed = await youtubeFetch(`http://127.0.0.1:${origin.port}/gzip`, undefined, env);
			assert.equal(await compressed.text(), "compressed-youtube-body");
		} finally {
			await proxy.close();
			await origin.close();
		}
	});

	it("routes requests through a SOCKS5h proxy using remote domain resolution and optional auth", async () => {
		const origin = await startOriginServer();
		const proxy = await startSocks5Proxy({
			username: "nas",
			password: "socks-secret-value",
			targetHostMap: { "youtube.relay.test": "127.0.0.1" },
		});
		try {
			const env = { LANNA_YOUTUBE_PROXY: `socks5h://nas:socks-secret-value@127.0.0.1:${proxy.port}` };
			const response = await youtubeFetch(`http://youtube.relay.test:${origin.port}/watch?v=test`, undefined, env);
			assert.equal(response.status, 200);
			const payload = (await response.json()) as { url: string; host: string };
			assert.equal(payload.url, "/watch?v=test");
			assert.equal(payload.host, `youtube.relay.test:${origin.port}`);
			assert.deepEqual(proxy.seenTargets, [`youtube.relay.test:${origin.port}`]);

			const badEnv = { LANNA_YOUTUBE_PROXY: `socks5h://nas:wrong-pass@127.0.0.1:${proxy.port}` };
			await assert.rejects(
				youtubeFetch(`http://youtube.relay.test:${origin.port}/watch?v=test`, undefined, badEnv),
				/authentication failed/,
			);
		} finally {
			await proxy.close();
			await origin.close();
		}
	});
});

describe("yt-dlp proxy wiring", () => {
	it("passes --proxy to yt-dlp for YouTube captions and audio, and omits it for TikTok", () => {
		const env = { LANNA_YOUTUBE_PROXY: "socks5h://nas.tail1234.ts.net:1080" };
		const captionArgs = ytDlpCaptionArgs("dQw4w9WgXcQ", ["sk"], "/tmp/out.%(ext)s", env);
		const audioArgs = ytDlpAudioArgs("dQw4w9WgXcQ", "/tmp/out.%(ext)s", env);
		const tiktokArgs = ytDlpTikTokArgs("tt_7412345678901234567", "/tmp/clip.%(ext)s");
		const directCaptionArgs = ytDlpCaptionArgs("dQw4w9WgXcQ", ["sk"], "/tmp/out.%(ext)s", {});

		assert.deepEqual(captionArgs.slice(0, 2), ["--proxy", "socks5h://nas.tail1234.ts.net:1080"]);
		assert.deepEqual(audioArgs.slice(0, 2), ["--proxy", "socks5h://nas.tail1234.ts.net:1080"]);
		assert.equal(tiktokArgs.includes("--proxy"), false);
		assert.equal(directCaptionArgs.includes("--proxy"), false);
	});
});
