import assert from "node:assert/strict";
import net from "node:net";
import { describe, it } from "node:test";
import { fromThisComputer } from "../src/server/remote-access.ts";
import {
	canOpenTailscale,
	parseServeEntries,
	portAnswers,
	serveFailureMessage,
	serveMappedPort,
	servePointsElsewhere,
	servesPort,
	serveUrl,
} from "../src/server/tailscale-serve.ts";

const SERVING = [
	"# Tailscale Serve is enabled for the following domain:",
	"",
	"https://lanna-pc.tail1a2b3c.ts.net/",
	"|-- / proxy http://127.0.0.1:33138",
].join("\n");

describe("the Serve address", () => {
	it("comes from `tailscale serve status`", () => {
		assert.equal(serveUrl(SERVING), "https://lanna-pc.tail1a2b3c.ts.net/");
	});

	it("is absent when Serve is not configured", () => {
		assert.equal(serveUrl("No serve config"), null);
	});
});

describe("the port Serve publishes", () => {
	it("is the one its proxy points at", () => {
		assert.equal(servesPort(SERVING, 33138), true);
	});

	it("is not a port Serve no longer points at", () => {
		assert.equal(servesPort(SERVING, 3010), false);
		assert.equal(servesPort("|-- / proxy http://localhost:30100", 3010), false);
	});
});

describe("the target Serve points at", () => {
	it("is read from the proxy line, whatever the loopback name", () => {
		assert.equal(serveMappedPort(SERVING), 33138);
		assert.equal(serveMappedPort("|-- / proxy http://localhost:31551"), 31551);
		assert.equal(serveMappedPort("|-- / proxy http://[::1]:3010"), 3010);
	});

	it("is absent when Serve has no mapping", () => {
		assert.equal(serveMappedPort("No serve config"), null);
	});

	it("matches Lanna's port when another service is also served on a custom port", () => {
		const multi = [
			"https://desktop-4l81e30.buffalo-mora.ts.net:42020 (tailnet only)",
			"|-- / proxy http://127.0.0.1:3773",
			"",
			"https://desktop-4l81e30.buffalo-mora.ts.net (tailnet only)",
			"|-- / proxy http://127.0.0.1:31551",
			"",
			"https://desktop-4l81e30.tail74951a.ts.net (tailnet only)",
			"|-- / proxy http://127.0.0.1:3010",
		].join("\n");
		assert.equal(parseServeEntries(multi).length, 3);
		assert.equal(servesPort(multi, 31551), true);
		assert.equal(servesPort(multi, 3010), true);
		assert.equal(serveUrl(multi, 31551), "https://desktop-4l81e30.buffalo-mora.ts.net");
		assert.equal(serveUrl(multi, 3010), "https://desktop-4l81e30.tail74951a.ts.net");
		assert.equal(serveMappedPort(multi, 31551), 31551);
		assert.equal(serveMappedPort(multi), 31551);
	});

	it("ignores unrelated custom-port entries when the default HTTPS port is free", () => {
		const otherOnly = [
			"https://desktop-4l81e30.buffalo-mora.ts.net:42020 (tailnet only)",
			"|-- / proxy http://127.0.0.1:3773",
		].join("\n");
		assert.equal(servesPort(otherOnly, 31551), false);
		assert.equal(serveMappedPort(otherOnly, 31551), null);
	});
});

describe("a Serve that answers on another port", () => {
	const mapping = (port: number) => ({
		installed: true,
		running: true,
		canOpen: true,
		serving: false,
		url: null,
		port,
	});

	it("is the one Lanna points here", () => {
		assert.equal(servePointsElsewhere(mapping(3010), 31551), true);
	});

	it("is left alone when it already serves this port", () => {
		assert.equal(servePointsElsewhere(mapping(31551), 31551), false);
	});

	it("is left alone when Serve has no mapping to change", () => {
		assert.equal(
			servePointsElsewhere(
				{ installed: true, running: true, canOpen: true, serving: false, url: null, port: null },
				31551,
			),
			false,
		);
	});

	it("is left alone while something still answers on that port", async () => {
		const server = net.createServer();
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const port = (server.address() as net.AddressInfo).port;
		assert.equal(await portAnswers(port), true);
		await new Promise<void>((resolve) => server.close(() => resolve()));
		assert.equal(await portAnswers(port), false);
	});
});

describe("what a failed start tells the owner", () => {
	it("names the link that enables Serve on the tailnet", () => {
		const message = serveFailureMessage(
			"Serve is not enabled on your tailnet. To enable, visit: https://login.tailscale.com/f/serve?node=n123",
		);
		assert.match(message, /not enabled/);
		assert.match(message, /https:\/\/login\.tailscale\.com\/f\/serve\?node=n123/);
	});

	it("names an old Tailscale when it rejects --bg", () => {
		assert.match(serveFailureMessage("flag provided but not defined: -bg\nUsage: tailscale serve"), /--bg/);
	});

	it("tells the owner when Tailscale is not running", () => {
		assert.match(
			serveFailureMessage("failed to connect to local tailscaled; it doesn't appear to be running"),
			/Tailscale is not running on this computer/,
		);
		assert.match(serveFailureMessage("Tailscale is stopped."), /Tailscale is not running on this computer/);
		assert.match(
			serveFailureMessage("503 Service Unavailable: no backend"),
			/Tailscale is not running on this computer/,
		);
	});

	it("tells the owner when Tailscale is not signed in", () => {
		assert.match(serveFailureMessage("Tailscale is logged out."), /Tailscale is not signed in on this computer/);
		assert.match(serveFailureMessage("needs login"), /Tailscale is not signed in on this computer/);
	});

	it("keeps the CLI's own words when it is something else", () => {
		assert.match(serveFailureMessage("something unexpected happened"), /something unexpected happened/);
	});
});

describe("only this computer sets up Serve", () => {
	it("accepts the loopback window", () => {
		assert.equal(fromThisComputer(new Headers(), "localhost:3010"), true);
		assert.equal(fromThisComputer(new Headers(), "127.0.0.1:3010"), true);
	});

	it("refuses a tailnet name, even with the identity headers Serve adds", () => {
		const headers = new Headers({
			"tailscale-user-login": "owner@example.com",
			"x-forwarded-host": "lanna-pc.tail1a2b3c.ts.net",
		});
		assert.equal(fromThisComputer(headers, "lanna-pc.tail1a2b3c.ts.net"), false);
	});

	it("refuses a loopback name that came through a proxy", () => {
		assert.equal(fromThisComputer(new Headers({ forwarded: "for=100.64.0.1" }), "localhost:3010"), false);
		assert.equal(fromThisComputer(new Headers(), "learn.example.com"), false);
	});
});

describe("opening Tailscale", () => {
	it("checks if the desktop GUI binary is available", () => {
		assert.equal(typeof canOpenTailscale(), "boolean");
	});
});
