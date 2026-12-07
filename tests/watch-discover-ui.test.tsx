import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CreatorsPanel } from "../components/watch/creators-panel.tsx";
import { YouTubeSection, type Discover } from "../components/watch/discover.tsx";
import type { DiscoverStateView } from "../src/core";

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
