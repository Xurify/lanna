import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as core from "../src/core/discover.ts";

const SLOVAK_CHANNEL = "UCB5vCakfZgmrW7WT75FAFEg";
const GERMAN_CHANNEL = "UCu86nwBWoPCM4AlB-_pbNcg";

// ─── Pure rules ─────────────────────────────────────────────────────────────

test("parseChannelInput: channel ids and links, handles, custom pages, a video; nothing else", () => {
	assert.deepEqual(core.parseChannelInput(SLOVAK_CHANNEL), { kind: "channel", id: SLOVAK_CHANNEL });
	assert.deepEqual(core.parseChannelInput(`https://www.youtube.com/channel/${SLOVAK_CHANNEL}/videos`), {
		kind: "channel",
		id: SLOVAK_CHANNEL,
	});
	assert.deepEqual(core.parseChannelInput("@foodinnature"), {
		kind: "page",
		url: "https://www.youtube.com/@foodinnature",
		handle: "@foodinnature",
	});
	assert.deepEqual(core.parseChannelInput("youtube.com/@foodinnature/videos"), {
		kind: "page",
		url: "https://www.youtube.com/@foodinnature",
		handle: "@foodinnature",
	});
	assert.deepEqual(core.parseChannelInput("https://www.youtube.com/c/Varenie"), {
		kind: "page",
		url: "https://www.youtube.com/c/Varenie",
	});
	assert.deepEqual(core.parseChannelInput("https://youtu.be/dQw4w9WgXcQ"), { kind: "video", id: "dQw4w9WgXcQ" });
	for (const bad of ["", "https://vimeo.com/123", "dQw4w9WgXcQ", "https://www.youtube.com/", "hello world"])
		assert.equal(core.parseChannelInput(bad), null, bad);
});

const FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom">
 <yt:channelId>B5vCakfZgmrW7WT75FAFEg</yt:channelId>
 <title>Food in Nature Slovakia</title>
 <entry>
  <yt:videoId>HHJXg-NBrEo</yt:videoId>
  <yt:channelId>${SLOVAK_CHANNEL}</yt:channelId>
  <title>Guláš &amp; knedle</title>
  <link rel="alternate" href="https://www.youtube.com/watch?v=HHJXg-NBrEo"/>
  <author><name>Food in Nature Slovakia</name></author>
  <published>2026-10-31T09:30:06+00:00</published>
 </entry>
 <entry>
  <yt:videoId>shortAAAAAA</yt:videoId>
  <title>Krátke</title>
  <link rel="alternate" href="https://www.youtube.com/shorts/shortAAAAAA"/>
 </entry>
</feed>`;

test("parseChannelFeed: the channel, its uploads with dates and entities decoded, shorts left out", () => {
	const feed = core.parseChannelFeed(FEED);
	assert.deepEqual(feed.channel, { id: SLOVAK_CHANNEL, name: "Food in Nature Slovakia" });
	assert.equal(feed.videos.length, 1);
	assert.deepEqual(feed.videos[0], {
		id: "HHJXg-NBrEo",
		title: "Guláš & knedle",
		channel: "Food in Nature Slovakia",
		channelId: SLOVAK_CHANNEL,
		at: "2026-10-31T09:30:06+00:00",
	});
});

const PAGE = {
	responseContext: { mainAppWebResponseContext: { loggedOut: false } },
	contents: {
		sections: [
			{
				videoRenderer: {
					videoId: "aaaaaaaaaaa",
					title: { runs: [{ text: "Varíme " }, { text: "doma" }] },
					ownerText: {
						runs: [{ text: "Kuchár", navigationEndpoint: { browseEndpoint: { browseId: SLOVAK_CHANNEL } } }],
					},
					lengthText: { simpleText: "12:05" },
				},
			},
			{
				lockupViewModel: {
					contentId: "bbbbbbbbbbb",
					contentType: "LOCKUP_CONTENT_TYPE_VIDEO",
					contentImage: {
						thumbnailViewModel: {
							overlays: [
								{ thumbnailBottomOverlayViewModel: { badges: [{ thumbnailBadgeViewModel: { text: "1:02:03" } }] } },
							],
						},
					},
					metadata: {
						lockupMetadataViewModel: {
							title: { content: "Rozhovor" },
							metadata: {
								contentMetadataViewModel: {
									metadataRows: [
										{
											metadataParts: [
												{
													text: {
														content: "Podcast",
														commandRuns: [
															{ onTap: { innertubeCommand: { browseEndpoint: { browseId: GERMAN_CHANNEL } } } },
														],
													},
												},
											],
										},
									],
								},
							},
						},
					},
				},
			},
			{
				lockupViewModel: {
					contentId: "PLxxxxxxxxxxxxxxxx",
					contentType: "LOCKUP_CONTENT_TYPE_PLAYLIST",
					metadata: { lockupMetadataViewModel: { title: { content: "A playlist" } } },
				},
			},
			{
				reelShelfRenderer: {
					items: [{ reelItemRenderer: { videoId: "ccccccccccc", headline: { simpleText: "Short" } } }],
				},
			},
			{ videoRenderer: { videoId: "aaaaaaaaaaa", title: { simpleText: "Duplicate" } } },
			{
				channelRenderer: {
					channelId: GERMAN_CHANNEL,
					title: { simpleText: "Leicht & lecker" },
					subscriberCountText: { simpleText: "@leichtlecker" },
				},
			},
		],
	},
};

test("extractVideos: old renderers and lockups, page order, once each, no shorts or playlists", () => {
	assert.deepEqual(core.extractVideos(PAGE), [
		{ id: "aaaaaaaaaaa", title: "Varíme doma", channel: "Kuchár", channelId: SLOVAK_CHANNEL, durationSec: 725 },
		{ id: "bbbbbbbbbbb", title: "Rozhovor", channel: "Podcast", channelId: GERMAN_CHANNEL, durationSec: 3723 },
	]);
	assert.deepEqual(core.extractChannels(PAGE), [
		{ id: GERMAN_CHANNEL, name: "Leicht & lecker", handle: "@leichtlecker" },
	]);
});

test("Takeout: history as JSON and as HTML (ads left out), subscriptions by shape, the kind told by content", () => {
	const json = JSON.stringify([
		{
			header: "YouTube",
			title: "Watched Varíme doma",
			titleUrl: "https://www.youtube.com/watch?v=aaaaaaaaaaa",
			subtitles: [{ name: "Kuchár", url: `https://www.youtube.com/channel/${SLOVAK_CHANNEL}` }],
			time: "2026-11-01T10:00:00Z",
		},
		{
			header: "YouTube",
			title: "Watched An ad",
			titleUrl: "https://www.youtube.com/watch?v=bbbbbbbbbbb",
			details: [{ name: "From Google Ads" }],
		},
		{ header: "YouTube", title: "Watched a video that has been removed" },
	]);
	assert.deepEqual(core.parseTakeoutHistory(json), [
		{
			id: "aaaaaaaaaaa",
			title: "Varíme doma",
			channel: "Kuchár",
			channelId: SLOVAK_CHANNEL,
			at: "2026-11-01T10:00:00Z",
		},
	]);
	const html = `<html><body><div class="outer-cell mdl-cell"><div class="content-cell">Watched&nbsp;<a href="https://www.youtube.com/watch?v=aaaaaaaaaaa">Varíme &amp; jeme</a><br><a href="https://www.youtube.com/channel/${SLOVAK_CHANNEL}">Kuchár</a><br>Nov 1, 2026</div></div><div class="outer-cell"><a href="https://www.youtube.com/watch?v=bbbbbbbbbbb">Ad</a> From Google Ads</div></body></html>`;
	assert.deepEqual(core.parseTakeoutHistory(html), [
		{ id: "aaaaaaaaaaa", title: "Varíme & jeme", channelId: SLOVAK_CHANNEL, channel: "Kuchár" },
	]);
	const csv = `Channel Id,Channel Url,Channel Title\n${SLOVAK_CHANNEL},http://www.youtube.com/channel/${SLOVAK_CHANNEL},"Food, in Nature"\n`;
	assert.deepEqual(core.parseTakeoutSubscriptions(csv), [{ id: SLOVAK_CHANNEL, name: "Food, in Nature" }]);
	assert.equal(core.takeoutKind(json), "history");
	assert.equal(core.takeoutKind(html), "history");
	assert.equal(core.takeoutKind(csv), "subscriptions");
	assert.equal(core.takeoutKind("hello"), null);
});

test("judgeSpoken: the automatic track decides; else the title, unless a translated set; too little to go on is unsure", () => {
	const sk = { lang: "sk", fallbacks: ["cs"] };
	assert.equal(core.judgeSpoken({ ...sk, tracks: ["sk:asr"] }), "yes");
	assert.equal(core.judgeSpoken({ ...sk, tracks: ["cs:asr", "en"] }), "yes", "a fallback's automatic track");
	assert.equal(
		core.judgeSpoken({ ...sk, tracks: ["pl:asr", "sk"], titleShare: 0.7, titleWords: 8 }),
		"yes",
		"a Slovak title over a mislabelled automatic track",
	);
	assert.equal(
		core.judgeSpoken({ ...sk, tracks: ["de", "sk", "en", "fr", "pl", "hu"], titleShare: 0.8, titleWords: 8 }),
		"unsure",
		"a translated set says nothing of the speech",
	);
	assert.equal(core.judgeSpoken({ ...sk, tracks: ["sk"], titleShare: 0.05, titleWords: 9 }), "no");
	assert.equal(core.judgeSpoken({ ...sk, tracks: ["sk"], titleShare: 0.9, titleWords: 2 }), "unsure");
});

test("judgeSpoken: YouTube's machine-translated automatic tracks are not speech", () => {
	const ru = { lang: "ru" };
	const translated = ["ar:asr", "en:asr", "fr:asr", "de:asr", "ru:asr", "es:asr", "uk:asr"];
	assert.equal(
		core.judgeSpoken({ ...ru, tracks: translated, titleShare: 0, titleWords: 8 }),
		"no",
		"an English video with a Russian automatic track",
	);
	assert.equal(core.judgeSpoken({ ...ru, tracks: translated }), "unsure", "no title to go on");
	assert.equal(
		core.judgeSpoken({ ...ru, tracks: translated, titleShare: 0.8, titleWords: 8 }),
		"yes",
		"a Russian title over the same set",
	);
	assert.equal(
		core.judgeSpoken({ ...ru, tracks: ["en:asr", "ru:asr"] }),
		"yes",
		"two automatic tracks are still speech",
	);
});

test("rejudgeSpoken: an old 'yes' on a translated set is judged by its title; a real one stays", () => {
	const set = ["ar:asr", "en:asr", "fr:asr", "de:asr", "ru:asr"];
	const old = scanned({ tracks: set, trackLang: "ru", spoken: "yes", titleShare: 0 });
	assert.equal(core.rejudgeSpoken(old).spoken, "no");
	assert.equal(
		core.rejudgeSpoken(scanned({ tracks: set, trackLang: "ru", spoken: "yes", titleShare: 0.7 })).spoken,
		"yes",
	);
	const real = scanned({ tracks: ["ru:asr"], trackLang: "ru", spoken: "yes", titleShare: 0 });
	assert.equal(core.rejudgeSpoken(real), real, "one automatic track is left as it was");
	assert.deepEqual(core.suggestCreators([core.rejudgeSpoken({ ...old, channelId: SLOVAK_CHANNEL })], new Set()), []);
});

function scanned(
	over: Partial<import("../src/core/discover.ts").ScannedVideo>,
): import("../src/core/discover.ts").ScannedVideo {
	return {
		id: "aaaaaaaaaaa",
		title: "t",
		durationSec: 600,
		scannedAt: "2026-11-05T00:00:00Z",
		tracks: ["sk:asr"],
		spoken: "yes",
		trackLang: "sk",
		captionKind: "captions",
		coverage: 0.95,
		wordsPerMin: 140,
		sources: ["creator"],
		...over,
	};
}

test("rankPicks: comfortable before a stretch before hard; sparse speech, unsure speech and automatic captions count less; library and dismissed left out", () => {
	const now = new Date("2026-11-05T12:00:00Z");
	const list = [
		scanned({ id: "hard0000000", coverage: 0.82 }),
		scanned({ id: "comfortable", coverage: 0.95 }),
		scanned({ id: "stretch0000", coverage: 0.9 }),
		scanned({ id: "musicvideo0", coverage: 0.96, wordsPerMin: 12 }),
		scanned({ id: "unsure00000", coverage: 0.95, spoken: "unsure" }),
		scanned({ id: "autocaption", coverage: 0.95, captionKind: "auto-captions" }),
		scanned({ id: "notspoken00", spoken: "no" }),
		scanned({ id: "nocaptions0", skip: "no-captions" }),
		scanned({ id: "inlibrary00" }),
	];
	const ids = core.rankPicks(list, { exclude: new Set(["inlibrary00"]), now }).map((p) => p.id);
	assert.deepEqual(ids, ["comfortable", "autocaption", "stretch0000", "unsure00000", "hard0000000", "musicvideo0"]);
	assert.equal(core.rankPicks([scanned({ coverage: 0.95 })], { now })[0]!.band, "comfortable");
});

test("channelImage: Google's image hosts only, the biggest picture, cropped small; nothing else", () => {
	const big = {
		thumbnails: [
			{ url: "https://yt3.ggpht.com/a=s48-c-k-c0x00ffffff-no-rj", width: 48 },
			{ url: "//yt3.ggpht.com/b=s176-c-k-c0x00ffffff-no-rj", width: 176 },
		],
	};
	assert.equal(core.channelImage(big), "https://yt3.ggpht.com/b=s96-c-k-c0x00ffffff-no-rj");
	assert.equal(core.channelImage(big.thumbnails), "https://yt3.ggpht.com/b=s96-c-k-c0x00ffffff-no-rj");
	assert.equal(core.channelImage({ thumbnails: [{ url: "https://evil.example/a.png" }] }), undefined);
	assert.equal(core.channelImage({ thumbnails: [{ url: "http://yt3.ggpht.com/a" }] }), undefined);
	assert.equal(core.channelImage({ thumbnails: [{ url: "https://yt3.ggpht.com.evil.example/a" }] }), undefined);
	assert.equal(core.channelImage(undefined), undefined);
	const [ch] = core.extractChannels({
		items: [{ channelRenderer: { channelId: SLOVAK_CHANNEL, title: { simpleText: "Sub" }, thumbnail: big } }],
	});
	assert.equal(ch?.avatar, "https://yt3.ggpht.com/b=s96-c-k-c0x00ffffff-no-rj");
});

test("suggestCreators: channels spoken in the language, subscribed first, saved and sparse ones left out", () => {
	const list = [
		scanned({ id: "a1111111111", channelId: SLOVAK_CHANNEL, channel: "Kuchár", sources: ["history"] }),
		scanned({ id: "a2222222222", channelId: SLOVAK_CHANNEL, channel: "Kuchár", sources: ["recommended"] }),
		scanned({ id: "b1111111111", channelId: GERMAN_CHANNEL, channel: "Leicht", sources: ["search"], spoken: "no" }),
		scanned({
			id: "c1111111111",
			channelId: "UCcccccccccccccccccccccc",
			channel: "Music",
			sources: ["history"],
			wordsPerMin: 10,
		}),
		scanned({ id: "d1111111111", channelId: "UCdddddddddddddddddddddd", channel: "Sub", sources: ["subscriptions"] }),
		scanned({ id: "e1111111111", channelId: "UCeeeeeeeeeeeeeeeeeeeeee", channel: "Saved", sources: ["history"] }),
	];
	const got = core.suggestCreators(list, new Set(["UCeeeeeeeeeeeeeeeeeeeeee"]), [
		{ id: "UCdddddddddddddddddddddd", name: "Sub" },
	]);
	assert.deepEqual(
		got.map((s) => [s.name, s.videos, s.from.join("+"), s.subscribed]),
		[
			["Sub", 1, "subscriptions", true],
			["Kuchár", 2, "history+recommended", false],
		],
	);
});

test("who is signed in: from the account switcher (name, handle, picture; never the email), or the page's top bar picture", () => {
	const switcher = `)]}'\n${JSON.stringify({
		actions: [
			{
				getMultiPageMenuAction: {
					menu: {
						multiPageMenuRenderer: {
							header: {
								googleAccountHeaderRenderer: {
									name: { simpleText: "Kristýna" },
									email: { simpleText: "kristyna@example.com" },
								},
							},
							sections: [
								{
									accountSectionListRenderer: {
										contents: [
											{
												accountItemSectionRenderer: {
													contents: [
														{
															accountItem: {
																accountName: { simpleText: "Other" },
																isSelected: false,
																accountPhoto: {
																	thumbnails: [
																		{ url: "https://yt3.ggpht.com/other=s88-c-k-c0x00ffffff-no-rj", width: 88 },
																	],
																},
															},
														},
														{
															accountItem: {
																accountName: { runs: [{ text: "Kristýna " }, { text: "N." }] },
																isSelected: true,
																channelHandle: { simpleText: "@kristyna" },
																accountPhoto: {
																	thumbnails: [
																		{ url: "https://lh3.googleusercontent.com/a/ABC=s32-c", width: 32 },
																		{ url: "https://lh3.googleusercontent.com/a/ABC=s88-c", width: 88 },
																	],
																},
															},
														},
													],
												},
											},
										],
									},
								},
							],
						},
					},
				},
			},
		],
	})}`;
	assert.deepEqual(core.accountFromSwitcher(switcher), {
		name: "Kristýna N.",
		handle: "@kristyna",
		photo: "https://lh3.googleusercontent.com/a/ABC=s96-c",
	});
	assert.equal(core.accountFromSwitcher(")]}'\n{}"), null);
	assert.equal(core.accountFromSwitcher("not json"), null);
	assert.deepEqual(
		core.accountFromSwitcher(
			JSON.stringify({
				accountItem: {
					accountName: { simpleText: "X" },
					accountPhoto: { thumbnails: [{ url: "https://evil.example/pic", width: 88 }] },
					channelHandle: { simpleText: "not a handle" },
				},
			}),
		),
		{ name: "X" },
		"a picture off Google's hosts and a malformed handle are dropped",
	);
});

test("awaitingCaptions: a fresh upload without captions is looked at again; an old one, or one with captions, is not", () => {
	const now = new Date("2026-11-06T12:00:00Z");
	const at = "2026-11-06T01:00:00Z";
	assert.equal(core.awaitingCaptions({ skip: "no-captions", publishedAt: at, scannedAt: at }, now), true);
	assert.equal(
		core.awaitingCaptions({ skip: "no-captions", publishedAt: "2026-11-01T01:00:00Z", scannedAt: at }, now),
		false,
		"old upload",
	);
	assert.equal(
		core.awaitingCaptions({ skip: "no-captions", scannedAt: at }, now),
		true,
		"no publishing date: counted from the first check",
	);
	assert.equal(core.awaitingCaptions({ skip: "no-captions", scannedAt: "2026-11-01T01:00:00Z" }, now), false);
	assert.equal(core.awaitingCaptions({ publishedAt: at, scannedAt: at }, now), false);
	assert.equal(core.awaitingCaptions({ skip: "too-long", publishedAt: at, scannedAt: at }, now), false);
});

describe("one creator's videos (search, newest, sort)", () => {
	const now = new Date("2026-11-06T12:00:00Z");
	const base = {
		title: "t",
		durationSec: 600,
		scannedAt: now.toISOString(),
		tracks: ["sk"],
		spoken: "yes" as const,
		trackLang: "sk",
		captionKind: "captions" as const,
		sources: ["creator" as const],
	};

	test("agoToIso reads YouTube's English relative dates, nothing else", () => {
		assert.equal(core.agoToIso("3 weeks ago", now), "2026-10-16T12:00:00.000Z");
		assert.equal(core.agoToIso("Streamed 2 days ago", now), "2026-11-04T12:00:00.000Z");
		assert.equal(core.agoToIso("pred 3 týždňami", now), undefined);
	});

	test("publishedTimes finds the date on an old renderer and on a lockup", () => {
		const page = {
			a: { videoRenderer: { videoId: "aaaaaaaaaaa", publishedTimeText: { simpleText: "4 months ago" } } },
			b: {
				lockupViewModel: {
					contentType: "LOCKUP_CONTENT_TYPE_VIDEO",
					contentId: "bbbbbbbbbbb",
					metadata: { rows: [{ parts: [{ text: { content: "17K views" } }, { text: { content: "2 days ago" } }] }] },
				},
			},
		};
		const times = core.publishedTimes(page);
		assert.equal(times.get("aaaaaaaaaaa"), "4 months ago");
		assert.equal(times.get("bbbbbbbbbbb"), "2 days ago");
	});

	test("every video says why it is or is not offered; only offered ones score", () => {
		const rows = core.creatorVideoRows(
			[
				{ ...base, id: "offered0000", coverage: 0.95, publishedAt: "2026-10-01T00:00:00Z" },
				{ ...base, id: "library0000" },
				{ ...base, id: "dismissed00" },
				{ ...base, id: "nocaptions0", skip: "no-captions" as const },
				{ ...base, id: "otherlang00", spoken: "no" as const },
			],
			{ library: new Set(["library0000"]), dismissed: new Set(["dismissed00"]), now },
		);
		assert.deepEqual(
			rows.map((r) => r.status),
			["offered", "in-library", "dismissed", "no-captions", "not-in-language"],
		);
		assert.ok(rows[0]!.score > 0);
		assert.ok(rows.slice(1).every((r) => r.score === 0));
	});

	test("best puts offered videos first; newest goes by date, undated last", () => {
		const rows = core.creatorVideoRows(
			[
				{ ...base, id: "oldgood0000", coverage: 0.95, publishedAt: "2026-01-01T00:00:00Z" },
				{ ...base, id: "newskipped0", skip: "too-long" as const, publishedAt: "2026-11-05T00:00:00Z" },
				{ ...base, id: "undated0000", coverage: 0.9 },
				{ ...base, id: "midgood0000", coverage: 0.7, publishedAt: "2026-06-01T00:00:00Z" },
			],
			{ library: new Set(), dismissed: new Set(), now },
		);
		assert.deepEqual(
			core.sortCreatorVideos(rows, "newest").map((r) => r.id),
			["newskipped0", "midgood0000", "oldgood0000", "undated0000"],
		);
		const best = core.sortCreatorVideos(rows, "best").map((r) => r.id);
		assert.equal(best.at(-1), "newskipped0");
		assert.equal(best[0], "oldgood0000");
	});
});
