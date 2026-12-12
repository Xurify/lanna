import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CreatorsPanel } from "../components/watch/creators-panel.tsx";
import { YouTubeSection, type Discover } from "../components/watch/discover.tsx";
import { Shelf } from "../components/watch/shelf.tsx";
import { resolveShelfTab, tabFromSearch } from "../components/watch/shelf-tab.ts";
import { wireDiscoverSync } from "../components/watch/use-discover.ts";
import { createNotifyHub } from "../components/server-events.tsx";
import { TranslationBanner } from "../components/watch/watch-preview.tsx";
import type { DiscoverStateView, VideoLibraryEntry, VideoRecord } from "../src/core";

function makeDiscover(overrides: Partial<DiscoverStateView> = {}): Discover {
	const state: DiscoverStateView = {
		creators: [],
		picks: [],
		suggestions: [],
		keepReady: false,
		refresh: { running: false, done: 0, total: 0 },
		youtube: {},
		searches: [],
		canSearch: true,
		checked: 0,
		offered: 0,
		...overrides,
	};
	return {
		state,
		setState: () => {},
		load: async () => {},
		apply: () => {},
	};
}

describe("CreatorsPanel layout", () => {
	it("gives the creator list vertical scroll constraints on wide layouts while keeping horizontal scroll on narrow ones", () => {
		const creators = Array.from({ length: 15 }, (_unused, index) => ({
			id: `UC${String(index).padStart(22, "0")}`,
			name: `Creator ${index + 1}`,
			addedAt: "2026-11-01T00:00:00.000Z",
			from: "link" as const,
			picks: index,
			videos: [],
			tooLong: 0,
			awaitingCaptions: 0,
		}));
		const html = renderToStaticMarkup(
			<CreatorsPanel d={makeDiscover({ creators })} canPrepare={true} onPrepare={() => {}} onCut={() => {}} />,
		);
		const listMatch = html.match(/<ul[^>]*aria-label="Your creators"[^>]*>/);
		assert.ok(listMatch, "expected Your creators list element");
		const listTag = listMatch[0];
		assert.match(listTag, /\boverflow-x-auto\b/);
		assert.match(listTag, /@3xl:overflow-y-auto/);
		assert.match(listTag, /@3xl:max-h-/);
		assert.match(listTag, /@3xl:sticky/);
		assert.doesNotMatch(listTag, /@3xl:overflow-visible/);
	});
});

describe("YouTubeSection connection controls", () => {
	const readAt = "2026-11-07T12:00:00.000Z";

	it("never renders Sign out alongside Connect YouTube when the desktop session is disconnected", () => {
		const html = renderToStaticMarkup(
			<YouTubeSection
				d={makeDiscover({
					youtube: {
						history: { at: readAt, via: "account", count: 147 },
						recommended: { at: readAt, via: "account", count: 20 },
						subscriptions: { at: readAt, via: "account", count: 100 },
					},
					youtubeAccount: { at: readAt, name: "Kristýna N.", handle: "@kristyna" },
				})}
				initialDesktop={{ connected: false }}
			/>,
		);
		assert.match(html, /data-testid="watch-youtube-connect"/);
		assert.doesNotMatch(html, /data-testid="watch-youtube-disconnect"/);
		assert.doesNotMatch(html, /data-testid="watch-youtube-read"/);
		assert.doesNotMatch(html, /data-testid="watch-youtube-account"/);
		assert.match(html, /You are signed out of YouTube/);
		assert.match(html, /data-testid="watch-youtube-forget"/);
	});

	it("renders Read again, account details, and Sign out only when the desktop session is connected", () => {
		const html = renderToStaticMarkup(
			<YouTubeSection
				d={makeDiscover({
					youtube: {
						history: { at: readAt, via: "account", count: 147 },
					},
					youtubeAccount: { at: readAt, name: "Kristýna N.", handle: "@kristyna" },
				})}
				initialDesktop={{ connected: true }}
			/>,
		);
		assert.match(html, /data-testid="watch-youtube-account"/);
		assert.match(html, /Signed in as Kristýna N\./);
		assert.match(html, /data-testid="watch-youtube-read"/);
		assert.match(html, /data-testid="watch-youtube-disconnect"/);
		assert.doesNotMatch(html, /data-testid="watch-youtube-connect"/);
	});

	it("shows the first-time Connect copy when disconnected with no prior account read", () => {
		const html = renderToStaticMarkup(<YouTubeSection d={makeDiscover()} initialDesktop={{ connected: false }} />);
		assert.match(html, /Connect your YouTube and the app reads your history/);
		assert.match(html, /data-testid="watch-youtube-connect"/);
		assert.doesNotMatch(html, /data-testid="watch-youtube-disconnect"/);
	});
});

describe("wireDiscoverSync SSE push and active-job fallback", () => {
	function makeVirtualClock() {
		let nowMs = 0;
		let nextId = 1;
		const pending = new Map<number, { at: number; callback: () => void }>();
		return {
			clock: {
				setTimeout(callback: () => void, ms: number) {
					const id = nextId++;
					pending.set(id, { at: nowMs + ms, callback });
					return id as unknown as ReturnType<typeof setTimeout>;
				},
				clearTimeout(handle: ReturnType<typeof setTimeout>) {
					pending.delete(handle as unknown as number);
				},
			},
			advanceTo(targetMs: number) {
				while (true) {
					let earliestId: number | null = null;
					let earliestAt = Infinity;
					for (const [id, entry] of pending) {
						if (entry.at <= targetMs && entry.at < earliestAt) {
							earliestAt = entry.at;
							earliestId = id;
						}
					}
					if (earliestId === null) break;
					const next = pending.get(earliestId)!;
					pending.delete(earliestId);
					nowMs = next.at;
					next.callback();
				}
				nowMs = targetMs;
			},
			pendingCount: () => pending.size,
		};
	}

	it("makes zero background requests over 30s while idle, even when avatars are missing", () => {
		const hub = createNotifyHub();
		const virtualClock = makeVirtualClock();
		let reloads = 0;
		const stop = wireDiscoverSync({
			hub,
			isRunning: () => false,
			hasMissingAvatars: () => true,
			onReload: () => {
				reloads += 1;
			},
			clock: virtualClock.clock,
		});
		virtualClock.advanceTo(30_000);
		assert.equal(reloads, 0);
		assert.equal(virtualClock.pendingCount(), 0);
		stop();
	});

	it("pushes updates via SSE activity-changed and only arms fallback while a refresh is running", () => {
		const hub = createNotifyHub();
		const virtualClock = makeVirtualClock();
		let running = true;
		let reloads = 0;
		const stop = wireDiscoverSync({
			hub,
			isRunning: () => running,
			hasMissingAvatars: () => false,
			onReload: () => {
				reloads += 1;
			},
			debounceMs: 200,
			fallbackMs: 10_000,
			clock: virtualClock.clock,
		});

		virtualClock.advanceTo(2_000);
		hub.dispatch("activity-changed", "{}");
		hub.dispatch("activity-changed", "{}");
		virtualClock.advanceTo(2_250);
		assert.equal(reloads, 1, "burst SSE frames coalesce into one debounced reload");

		// Fallback fires only if the active job goes silent for fallbackMs
		virtualClock.advanceTo(12_300);
		assert.equal(reloads, 2, "active-job safety fallback fires after silence");

		// Once refresh finishes, no further fallback timers run
		running = false;
		hub.dispatch("activity-changed", "{}");
		virtualClock.advanceTo(12_600);
		assert.equal(reloads, 3);
		virtualClock.advanceTo(45_000);
		assert.equal(reloads, 3, "no timers fire once the job finishes");
		assert.equal(virtualClock.pendingCount(), 0);
		stop();
	});

	it("resyncs immediately on SSE reconnect when a refresh is active", () => {
		const hub = createNotifyHub();
		const virtualClock = makeVirtualClock();
		let reloads = 0;
		const stop = wireDiscoverSync({
			hub,
			isRunning: () => true,
			hasMissingAvatars: () => false,
			onReload: () => {
				reloads += 1;
			},
			clock: virtualClock.clock,
		});
		hub.fireOpen();
		assert.equal(reloads, 1);
		stop();
	});
});

describe("Media recommendations", () => {
	const clip: VideoLibraryEntry = {
		id: "skVid000001",
		title: "New clip",
		level: "A2",
		createdAt: "2026-12-01T10:00:00Z",
		lang: "sk",
		trackLang: "sk",
		coverage: 0.45,
		durationSec: 30,
		wordCount: 42,
		segments: 4,
		preTeach: [],
		source: "captions",
		model: "test",
		watches: 0,
	};
	const render = (library: VideoLibraryEntry[], canPrepare = true) =>
		renderToStaticMarkup(
			<Shelf
				state={{ library, canPrepare, canTranscribe: false, watchedToday: 0, translateInto: "en", preparing: [] }}
				running={[]}
				initialTab="picks"
				discover={makeDiscover()}
				onOpen={() => {}}
				onPrepare={() => {}}
				onDelete={() => {}}
			/>,
		);
	it("offers preparation or an easier clip without removing the original", () => {
		assert.match(render([clip]), /Get ready for this clip/);
		assert.match(
			render([{ ...clip, id: "skVid000002", coverage: 0.98 }, clip]),
			/Try an easier clip.*Get ready for this clip/,
		);
		assert.match(render([clip], false), /Try easier listening.*Open clip anyway/);
		assert.match(render([{ ...clip, preTeach: ["word"] }], false), /Review key words/);
	});
	it("leaves playback first for comfortable and unmeasured clips", () => {
		assert.match(render([{ ...clip, coverage: 0.95 }]), /Start watching/);
		assert.match(render([{ ...clip, trackLang: "en" }]), /Start watching/);
	});
});

describe("Shelf Back tab return and Watch preview translation error", () => {
	it("restores the shelf tab from the address bar when returning from a video via Back", () => {
		assert.equal(tabFromSearch("?tab=videos"), "videos");
		assert.equal(tabFromSearch("?tab=creators"), "creators");
		assert.equal(tabFromSearch("?tab=bogus"), null);
		assert.equal(
			resolveShelfTab({
				addressSearch: "?tab=creators",
				initialTab: "picks",
				lastTab: "videos",
				shownPicks: 5,
				libraryCount: 3,
				creatorCount: 2,
			}),
			"creators",
		);
		assert.equal(
			resolveShelfTab({
				addressSearch: "",
				lastTab: "videos",
				shownPicks: 5,
				libraryCount: 3,
				creatorCount: 2,
			}),
			"videos",
		);
	});

	it("renders the provider-named translation error on the video preview card", () => {
		const video: VideoRecord = {
			id: "skErr000002",
			lang: "sk",
			url: "https://www.youtube.com/watch?v=skErr000002",
			title: "Vlak do Bratislavy",
			durationSec: 12,
			source: { kind: "auto-captions", trackLang: "sk", via: "test" },
			level: "A2",
			createdAt: "2026-12-01T10:00:00Z",
			segments: [{ i: 0, start: 0, end: 3, sk: "Dnes je voda studená.", en: "", tokens: [] }],
			questions: [],
			preTeach: [],
			coverage: 0.9,
			wordCount: 4,
			unknownCount: 1,
			usage: { model: "openai:gpt-5.4-mini", steps: [] },
			translatedBy: "none",
			untranslated: 1,
			translationError: "OpenAI did not accept the API key, so gpt-5.4-mini could not run.",
		};
		const html = renderToStaticMarkup(
			<TranslationBanner video={video} translateInto="en" canFind={true} regenerating={null} onTranslate={() => {}} />,
		);
		assert.match(html, /data-testid="watch-translate-error"/);
		assert.match(html, /OpenAI did not accept the API key, so gpt-5\.4-mini could not run\./);
	});
});
