import * as http from "node:http";
import * as https from "node:https";
import * as net from "node:net";
import { Readable, Transform, pipeline, type TransformCallback } from "node:stream";
import * as tls from "node:tls";
import * as zlib from "node:zlib";

const SUPPORTED_SCHEMES = new Set(["http:", "https:", "socks5:", "socks5h:"]);
const NO_BODY_STATUSES = new Set([101, 204, 205, 304]);
const MAX_HEADER_BYTES = 64 * 1024;

export interface ParsedYouTubeProxy {
	raw: string;
	protocol: "http:" | "https:" | "socks5:" | "socks5h:";
	hostname: string;
	port: number;
	username: string;
	password: string;
}

function defaultProxyPort(protocol: ParsedYouTubeProxy["protocol"]): number {
	if (protocol === "https:") return 443;
	if (protocol === "http:") return 80;
	return 1080;
}

export function parseYouTubeProxy(env: Record<string, string | undefined> = process.env): ParsedYouTubeProxy | null {
	const raw = env.LANNA_YOUTUBE_PROXY?.trim();
	if (!raw) return null;
	let parsed: URL;
	try {
		parsed = new URL(raw);
	} catch {
		throw new Error("LANNA_YOUTUBE_PROXY is not a valid proxy URL.");
	}
	if (!SUPPORTED_SCHEMES.has(parsed.protocol)) {
		throw new Error("LANNA_YOUTUBE_PROXY must use http://, https://, socks5://, or socks5h://.");
	}
	const hostname = parsed.hostname.replace(/^\[|\]$/g, "");
	if (!hostname) {
		throw new Error("LANNA_YOUTUBE_PROXY must include a host name.");
	}
	const protocol = parsed.protocol as ParsedYouTubeProxy["protocol"];
	const port = parsed.port ? Number(parsed.port) : defaultProxyPort(protocol);
	if (!Number.isInteger(port) || port < 1 || port > 65535) {
		throw new Error("LANNA_YOUTUBE_PROXY has an invalid port.");
	}
	return {
		raw,
		protocol,
		hostname,
		port,
		username: decodeURIComponent(parsed.username),
		password: decodeURIComponent(parsed.password),
	};
}

export function youtubeProxyUrl(env: Record<string, string | undefined> = process.env): string | null {
	return parseYouTubeProxy(env)?.raw ?? null;
}

export function ytDlpProxyArgs(env: Record<string, string | undefined> = process.env): string[] {
	const proxy = youtubeProxyUrl(env);
	return proxy ? ["--proxy", proxy] : [];
}

export function youtubeProxySecrets(env: Record<string, string | undefined> = process.env): string[] {
	const raw = env.LANNA_YOUTUBE_PROXY?.trim();
	if (!raw) return [];
	const secrets: string[] = [];
	try {
		const parsed = new URL(raw);
		if (parsed.password) {
			secrets.push(raw);
			secrets.push(parsed.password);
			const decoded = decodeURIComponent(parsed.password);
			if (decoded !== parsed.password) secrets.push(decoded);
		}
	} catch {
		if (raw.includes("@")) secrets.push(raw);
	}
	return secrets;
}

function abortReason(signal: AbortSignal): Error {
	if (signal.reason instanceof Error) return signal.reason;
	const abortError = new Error("The operation was aborted.");
	abortError.name = "AbortError";
	return abortError;
}

function readExact(socket: net.Socket, count: number, signal?: AbortSignal): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(abortReason(signal));
			return;
		}
		const chunks: Buffer[] = [];
		let total = 0;

		const cleanup = () => {
			socket.off("data", onData);
			socket.off("error", onError);
			socket.off("end", onEnd);
			signal?.removeEventListener("abort", onAbort);
		};
		const onAbort = () => {
			cleanup();
			socket.destroy();
			reject(abortReason(signal!));
		};
		const onError = (error: Error) => {
			cleanup();
			reject(error);
		};
		const onEnd = () => {
			cleanup();
			reject(new Error("YouTube proxy closed the connection unexpectedly."));
		};
		const onData = (chunk: Buffer) => {
			chunks.push(chunk);
			total += chunk.length;
			if (total < count) return;
			cleanup();
			const combined = Buffer.concat(chunks, total);
			const result = combined.subarray(0, count);
			const remainder = combined.subarray(count);
			socket.pause();
			if (remainder.length > 0) socket.unshift(remainder);
			resolve(result);
		};

		signal?.addEventListener("abort", onAbort, { once: true });
		socket.on("data", onData);
		socket.once("error", onError);
		socket.once("end", onEnd);
		socket.resume();
	});
}

function readUntilHeaderEnd(socket: net.Socket, signal?: AbortSignal): Promise<{ head: Buffer; remainder: Buffer }> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(abortReason(signal));
			return;
		}
		const chunks: Buffer[] = [];
		let total = 0;

		const cleanup = () => {
			socket.off("data", onData);
			socket.off("error", onError);
			socket.off("end", onEnd);
			signal?.removeEventListener("abort", onAbort);
		};
		const onAbort = () => {
			cleanup();
			socket.destroy();
			reject(abortReason(signal!));
		};
		const onError = (error: Error) => {
			cleanup();
			reject(error);
		};
		const onEnd = () => {
			cleanup();
			reject(new Error("YouTube proxy closed the connection before sending response headers."));
		};
		const onData = (chunk: Buffer) => {
			chunks.push(chunk);
			total += chunk.length;
			const combined = Buffer.concat(chunks, total);
			const boundary = combined.indexOf("\r\n\r\n");
			if (boundary >= 0) {
				cleanup();
				socket.pause();
				resolve({
					head: combined.subarray(0, boundary),
					remainder: combined.subarray(boundary + 4),
				});
				return;
			}
			if (total > MAX_HEADER_BYTES) {
				cleanup();
				socket.destroy();
				reject(new Error("YouTube proxy response headers exceeded limit."));
			}
		};

		signal?.addEventListener("abort", onAbort, { once: true });
		socket.on("data", onData);
		socket.once("error", onError);
		socket.once("end", onEnd);
		socket.resume();
	});
}

function connectTcp(host: string, port: number, signal?: AbortSignal): Promise<net.Socket> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(abortReason(signal));
			return;
		}
		const socket = net.connect({ host, port });
		const cleanup = () => {
			socket.off("connect", onConnect);
			socket.off("error", onError);
			signal?.removeEventListener("abort", onAbort);
		};
		const onAbort = () => {
			cleanup();
			socket.destroy();
			reject(abortReason(signal!));
		};
		const onConnect = () => {
			cleanup();
			resolve(socket);
		};
		const onError = (error: Error) => {
			cleanup();
			reject(error);
		};
		signal?.addEventListener("abort", onAbort, { once: true });
		socket.once("connect", onConnect);
		socket.once("error", onError);
	});
}

function connectTls(options: tls.ConnectionOptions, signal?: AbortSignal): Promise<tls.TLSSocket> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(abortReason(signal));
			return;
		}
		const socket = tls.connect(options);
		const cleanup = () => {
			socket.off("secureConnect", onConnect);
			socket.off("error", onError);
			signal?.removeEventListener("abort", onAbort);
		};
		const onAbort = () => {
			cleanup();
			socket.destroy();
			reject(abortReason(signal!));
		};
		const onConnect = () => {
			cleanup();
			resolve(socket);
		};
		const onError = (error: Error) => {
			cleanup();
			reject(error);
		};
		signal?.addEventListener("abort", onAbort, { once: true });
		socket.once("secureConnect", onConnect);
		socket.once("error", onError);
	});
}

// RFC 1928 (SOCKS5) + RFC 1929 (username/password auth), using ATYP 0x03 so DNS resolves on the proxy host.
async function openSocks5Tunnel(
	proxy: ParsedYouTubeProxy,
	targetHost: string,
	targetPort: number,
	signal?: AbortSignal,
): Promise<net.Socket> {
	const socket = await connectTcp(proxy.hostname, proxy.port, signal);
	try {
		const hasAuth = Boolean(proxy.username || proxy.password);
		const greeting = hasAuth ? Buffer.from([0x05, 0x02, 0x00, 0x02]) : Buffer.from([0x05, 0x01, 0x00]);
		socket.write(greeting);
		const choice = await readExact(socket, 2, signal);
		if (choice[0] !== 0x05) throw new Error("YouTube SOCKS5 proxy returned an invalid protocol version.");
		if (choice[1] === 0xff) throw new Error("YouTube SOCKS5 proxy rejected authentication methods.");
		if (choice[1] === 0x02) {
			const userBytes = Buffer.from(proxy.username, "utf8");
			const passBytes = Buffer.from(proxy.password, "utf8");
			if (userBytes.length > 255 || passBytes.length > 255) {
				throw new Error("YouTube SOCKS5 proxy credentials exceed 255 bytes.");
			}
			socket.write(
				Buffer.concat([Buffer.from([0x01, userBytes.length]), userBytes, Buffer.from([passBytes.length]), passBytes]),
			);
			const authReply = await readExact(socket, 2, signal);
			if (authReply[0] !== 0x01 || authReply[1] !== 0x00) {
				throw new Error("YouTube SOCKS5 proxy authentication failed.");
			}
		} else if (choice[1] !== 0x00) {
			throw new Error(`YouTube SOCKS5 proxy selected unsupported auth method ${choice[1]}.`);
		}

		const hostBytes = Buffer.from(targetHost, "utf8");
		if (hostBytes.length > 255) throw new Error("Target host name exceeds SOCKS5 limit.");
		const portBytes = Buffer.alloc(2);
		portBytes.writeUInt16BE(targetPort, 0);
		socket.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00, 0x03, hostBytes.length]), hostBytes, portBytes]));

		const replyHeader = await readExact(socket, 4, signal);
		if (replyHeader[0] !== 0x05 || replyHeader[1] !== 0x00) {
			throw new Error(`YouTube SOCKS5 proxy refused the connection (code ${replyHeader[1]}).`);
		}
		const atyp = replyHeader[3];
		if (atyp === 0x01) await readExact(socket, 6, signal);
		else if (atyp === 0x04) await readExact(socket, 18, signal);
		else if (atyp === 0x03) {
			const len = (await readExact(socket, 1, signal))[0]!;
			await readExact(socket, len + 2, signal);
		} else {
			throw new Error("YouTube SOCKS5 proxy returned an unknown address type.");
		}
		return socket;
	} catch (error) {
		socket.destroy();
		throw error;
	}
}

function proxyAuthorizationHeader(proxy: ParsedYouTubeProxy): string | undefined {
	if (!proxy.username && !proxy.password) return undefined;
	return `Basic ${Buffer.from(`${proxy.username}:${proxy.password}`).toString("base64")}`;
}

async function openHttpConnectTunnel(
	proxy: ParsedYouTubeProxy,
	targetHost: string,
	targetPort: number,
	signal?: AbortSignal,
): Promise<net.Socket> {
	const socket =
		proxy.protocol === "https:"
			? await connectTls({ host: proxy.hostname, port: proxy.port, servername: proxy.hostname }, signal)
			: await connectTcp(proxy.hostname, proxy.port, signal);
	try {
		const authority = `${targetHost}:${targetPort}`;
		const lines = [`CONNECT ${authority} HTTP/1.1`, `Host: ${authority}`];
		const auth = proxyAuthorizationHeader(proxy);
		if (auth) lines.push(`Proxy-Authorization: ${auth}`);
		lines.push("", "");
		socket.write(lines.join("\r\n"));
		const { head, remainder } = await readUntilHeaderEnd(socket, signal);
		const statusLine = head.toString("latin1").split("\r\n")[0] ?? "";
		const statusMatch = /^HTTP\/\d+\.\d+\s+(\d{3})/.exec(statusLine);
		const statusCode = statusMatch ? Number(statusMatch[1]) : 0;
		if (statusCode !== 200) {
			throw new Error(`YouTube proxy refused CONNECT (${statusCode}).`);
		}
		if (remainder.length > 0) socket.unshift(remainder);
		return socket;
	} catch (error) {
		socket.destroy();
		throw error;
	}
}

function normalizeHeaders(input?: HeadersInit): Record<string, string> {
	const result: Record<string, string> = {};
	if (!input) return result;
	const headers = new Headers(input);
	headers.forEach((value, key) => {
		result[key] = value;
	});
	return result;
}

function toWebHeaders(raw: http.IncomingHttpHeaders): Headers {
	const headers = new Headers();
	for (const [name, value] of Object.entries(raw)) {
		if (Array.isArray(value)) {
			for (const item of value) headers.append(name, item);
		} else if (value !== undefined) {
			headers.set(name, value);
		}
	}
	return headers;
}

function decoderFor(encoding: string) {
	switch (encoding.trim().toLowerCase()) {
		case "":
		case "identity":
			return null;
		case "gzip":
		case "x-gzip":
			return zlib.createGunzip();
		case "deflate":
			return zlib.createInflate();
		case "br":
			return zlib.createBrotliDecompress();
		default:
			return null;
	}
}

// RFC 9112 section 7.1 chunked transfer-coding decoder for raw tunneled HTTP/1.1 sockets.
function createChunkedDecoder(): Transform {
	let buffer = Buffer.alloc(0);
	let expected: number | null = null;
	let finished = false;

	return new Transform({
		transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback) {
			if (finished) {
				callback();
				return;
			}
			buffer = Buffer.concat([buffer, chunk]);
			while (true) {
				if (expected === null) {
					const lineEnd = buffer.indexOf("\r\n");
					if (lineEnd < 0) break;
					const sizeToken = buffer.subarray(0, lineEnd).toString("ascii").split(";")[0]!.trim();
					const size = Number.parseInt(sizeToken, 16);
					if (!Number.isFinite(size) || size < 0) {
						callback(new Error("Invalid chunked transfer encoding from YouTube proxy."));
						return;
					}
					buffer = buffer.subarray(lineEnd + 2);
					if (size === 0) {
						finished = true;
						this.push(null);
						callback();
						return;
					}
					expected = size;
				}
				if (buffer.length < expected + 2) break;
				this.push(buffer.subarray(0, expected));
				buffer = buffer.subarray(expected + 2);
				expected = null;
			}
			callback();
		},
	});
}

function createLengthLimiter(contentLength: number): Transform {
	let remaining = contentLength;
	return new Transform({
		transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback) {
			if (remaining <= 0) {
				callback();
				return;
			}
			const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
			remaining -= slice.length;
			this.push(slice);
			if (remaining === 0) this.push(null);
			callback();
		},
	});
}

async function bodyBuffer(body?: BodyInit | null): Promise<Buffer | undefined> {
	if (body === undefined || body === null) return undefined;
	if (typeof body === "string") return Buffer.from(body, "utf8");
	if (body instanceof Uint8Array) return Buffer.from(body);
	if (body instanceof ArrayBuffer) return Buffer.from(body);
	if (body instanceof URLSearchParams) return Buffer.from(body.toString(), "utf8");
	if (body instanceof Blob) return Buffer.from(await body.arrayBuffer());
	return Buffer.from(await new Response(body).arrayBuffer());
}

function buildWebResponse(
	targetUrl: URL,
	method: string,
	status: number,
	statusText: string,
	headers: Headers,
	bodyStream: Readable | null,
): Response {
	const decoder = decoderFor(headers.get("content-encoding") ?? "");
	let payload: ReadableStream | null = null;
	if (bodyStream && !NO_BODY_STATUSES.has(status) && method !== "HEAD") {
		if (decoder) {
			headers.delete("content-encoding");
			headers.delete("content-length");
			pipeline(bodyStream, decoder, () => {});
			payload = Readable.toWeb(decoder) as ReadableStream;
		} else {
			payload = Readable.toWeb(bodyStream) as ReadableStream;
		}
	} else {
		bodyStream?.resume();
	}
	const response = new Response(payload, { status, statusText, headers });
	Object.defineProperty(response, "url", { value: targetUrl.href });
	return response;
}

async function sendHttp1OverSocket(
	socket: net.Socket,
	targetUrl: URL,
	method: string,
	headers: Record<string, string>,
	payload: Buffer | undefined,
	signal?: AbortSignal,
): Promise<Response> {
	const headerLines = [`${method} ${targetUrl.pathname}${targetUrl.search} HTTP/1.1`, `host: ${targetUrl.host}`];
	for (const [key, value] of Object.entries(headers)) {
		if (key.toLowerCase() === "host") continue;
		headerLines.push(`${key}: ${value}`);
	}
	headerLines.push("", "");
	socket.write(headerLines.join("\r\n"));
	if (payload && payload.byteLength > 0) socket.write(payload);

	const { head, remainder } = await readUntilHeaderEnd(socket, signal);
	const lines = head.toString("latin1").split("\r\n");
	const statusLine = lines[0] ?? "";
	const match = /^HTTP\/\d+\.\d+\s+(\d{3})(?:\s+(.*))?$/.exec(statusLine);
	if (!match) {
		socket.destroy();
		throw new Error("Invalid HTTP response from YouTube proxy.");
	}
	const status = Number(match[1]);
	const statusText = match[2] ?? "";
	const responseHeaders = new Headers();
	for (const line of lines.slice(1)) {
		const colon = line.indexOf(":");
		if (colon <= 0) continue;
		responseHeaders.append(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
	}

	if (NO_BODY_STATUSES.has(status) || method === "HEAD") {
		socket.destroy();
		return buildWebResponse(targetUrl, method, status, statusText, responseHeaders, null);
	}

	if (remainder.length > 0) socket.unshift(remainder);
	let stream: Readable = socket;
	const transferEncoding = (responseHeaders.get("transfer-encoding") ?? "").toLowerCase();
	const contentLengthHeader = responseHeaders.get("content-length");
	if (transferEncoding.includes("chunked")) {
		const unchunked = createChunkedDecoder();
		pipeline(socket, unchunked, () => socket.destroy());
		stream = unchunked;
	} else if (contentLengthHeader !== null) {
		const contentLength = Number.parseInt(contentLengthHeader, 10);
		if (Number.isFinite(contentLength) && contentLength >= 0) {
			const limited = createLengthLimiter(contentLength);
			pipeline(socket, limited, () => socket.destroy());
			stream = limited;
		}
	}
	socket.resume();
	return buildWebResponse(targetUrl, method, status, statusText, responseHeaders, stream);
}

async function fetchThroughProxy(
	targetUrl: URL,
	init: RequestInit | undefined,
	proxy: ParsedYouTubeProxy,
): Promise<Response> {
	const method = (init?.method ?? "GET").toUpperCase();
	const signal = init?.signal ?? undefined;
	const headers = normalizeHeaders(init?.headers);
	if (!("accept-encoding" in headers)) headers["accept-encoding"] = "gzip, deflate, br";
	if (!("connection" in headers)) headers.connection = "close";
	const payload = await bodyBuffer(init?.body);
	if (payload !== undefined && !("content-length" in headers)) {
		headers["content-length"] = String(payload.byteLength);
	}

	const isTlsTarget = targetUrl.protocol === "https:";
	const targetPort = targetUrl.port ? Number(targetUrl.port) : isTlsTarget ? 443 : 80;
	const targetHost = targetUrl.hostname.replace(/^\[|\]$/g, "");

	if (!isTlsTarget && (proxy.protocol === "http:" || proxy.protocol === "https:")) {
		const auth = proxyAuthorizationHeader(proxy);
		if (auth) headers["proxy-authorization"] = auth;
		headers.host = targetUrl.host;
		const client = proxy.protocol === "https:" ? https : http;
		return new Promise((resolve, reject) => {
			const outgoing = client.request(
				{
					host: proxy.hostname,
					port: proxy.port,
					method,
					path: targetUrl.href,
					headers,
					signal,
					agent: false,
				},
				(incoming) =>
					resolve(
						buildWebResponse(
							targetUrl,
							method,
							incoming.statusCode ?? 0,
							incoming.statusMessage ?? "",
							toWebHeaders(incoming.headers),
							incoming,
						),
					),
			);
			outgoing.once("error", reject);
			if (payload !== undefined) outgoing.write(payload);
			outgoing.end();
		});
	}

	const rawTunnel =
		proxy.protocol === "socks5:" || proxy.protocol === "socks5h:"
			? await openSocks5Tunnel(proxy, targetHost, targetPort, signal)
			: await openHttpConnectTunnel(proxy, targetHost, targetPort, signal);

	let transportSocket: net.Socket = rawTunnel;
	if (isTlsTarget) {
		try {
			transportSocket = await connectTls(
				{
					socket: rawTunnel,
					servername: net.isIP(targetHost) ? undefined : targetHost,
				},
				signal,
			);
		} catch (error) {
			rawTunnel.destroy();
			throw error;
		}
	}

	try {
		return await sendHttp1OverSocket(transportSocket, targetUrl, method, headers, payload, signal);
	} catch (error) {
		transportSocket.destroy();
		throw error;
	}
}

export async function youtubeFetch(
	input: string | URL,
	init?: RequestInit,
	env: Record<string, string | undefined> = process.env,
): Promise<Response> {
	const proxy = parseYouTubeProxy(env);
	if (!proxy) return fetch(input, init);
	const targetUrl = input instanceof URL ? input : new URL(input);
	return fetchThroughProxy(targetUrl, init, proxy);
}
