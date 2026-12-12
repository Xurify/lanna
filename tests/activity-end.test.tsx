import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime.js";
import { parseHTML } from "linkedom";
import { ListenPlayer } from "@/components/listen/listen-player";
import { EndScreen } from "@/components/lesson/lesson-end-screen";
import { End as ReadingEnd } from "@/components/reading/reader-end";
import { _resetSessionsForTests } from "@/components/session-save";
import { SpeechDebriefView } from "@/components/speak/speech-debrief";
import type { ListenPlan, PlanTask } from "@/src/core";
import { patchGlobals } from "./helpers/globals.ts";

let root: Root;
let restore: () => void;
let storage: Map<string, string>;
const destinations: string[] = [];
const router: AppRouterInstance = {
	push: (url) => destinations.push(url),
	back() {},
	forward() {},
	refresh() {},
	replace() {},
	prefetch() {},
	bfcacheId: "test",
};

beforeEach(() => {
	const dom = parseHTML('<html data-lanna-language="slovak"><body><main></main></body></html>');
	storage = new Map([["lanna-sound", "0"]]);
	destinations.length = 0;
	restore = patchGlobals({
		React,
		window: dom.window,
		document: dom.document,
		location: new URL("http://localhost/lesson?unit=gen"),
		Element: dom.window.Element,
		HTMLElement: dom.window.HTMLElement,
		HTMLInputElement: dom.window.HTMLInputElement,
		HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
		IS_REACT_ACT_ENVIRONMENT: true,
		localStorage: {
			getItem: (key: string) => storage.get(key) ?? null,
			setItem: (key: string, value: string) => storage.set(key, value),
			removeItem: (key: string) => storage.delete(key),
		},
	});
	root = createRoot(document.querySelector("main")!);
});

afterEach(async () => {
	await act(async () => root.unmount());
	_resetSessionsForTests();
	restore();
});

const render = (node: React.ReactNode) =>
	act(async () => root.render(<AppRouterContext.Provider value={router}>{node}</AppRouterContext.Provider>));
const find = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = (id: string) => act(async () => find(id)!.click());

test("Listen can restart before a save settles, after it settles, and while a failed save stays queued", async (t) => {
	const plan: ListenPlan = {
		known: 5,
		coverage: 1,
		items: Array.from({ length: 5 }, (_, i) => ({
			id: String(i),
			slug: "item",
			lemma: "item",
			gloss: "",
			sentence: "Test.",
			translation: "",
			options: [],
			stretch: [],
			coverage: 1,
			words: 1,
		})),
	};
	const posts: Array<(response: Response) => void> = [];
	const gets: string[] = [];
	t.after(
		patchGlobals({
			fetch: async (url: string, init?: RequestInit) => {
				if (init?.method === "POST") return new Promise<Response>((resolve) => posts.push(resolve));
				gets.push(url);
				return Response.json(plan);
			},
		}),
	);
	const queued = () => JSON.parse(storage.get("lanna-session-outbox") ?? "[]") as Array<{ id: string }>;
	const finish = async () => {
		for (let i = 0; i < 5; i++) {
			await click("listen-give-up");
			await click("listen-continue");
		}
		assert.equal(find("listen-again")?.textContent, "5 more");
	};
	const saved = (xp: number) => Response.json({ xp, correct: 0, almost: 0, total: 5, queued: [] });
	await render(<ListenPlayer count={5} initialPlan={plan} />);
	await finish();
	await click("listen-again");
	assert.equal(queued().length, 1);
	await act(async () => posts[0]!(saved(41)));
	assert.ok(find("listen-input"));
	assert.equal(queued().length, 0);
	await finish();
	await act(async () => posts[1]!(saved(42)));
	assert.match(find("listen-end")!.textContent!, /\+42/);
	await click("listen-again");
	await finish();
	const pending = queued()[0]!.id;
	await click("listen-again");
	await act(async () => posts[2]!(new Response(null, { status: 503 })));
	assert.ok(find("listen-input"));
	assert.equal(queued()[0]!.id, pending);
	assert.deepEqual(gets, Array(3).fill("/api/listen?count=5"));
	await finish();
	await act(async () => posts[3]!(new Response(null, { status: 503 })));
	const retry = document.querySelector<HTMLButtonElement>('[role="status"] button');
	assert.ok(retry);
	await act(async () => retry.click());
	assert.equal(queued().length, 2);
	await act(async () => posts[4]!(saved(43)));
	assert.match(find("listen-end")!.textContent!, /\+43/);
	assert.deepEqual(
		queued().map((entry) => entry.id),
		[pending],
	);
});

test("the reading score explains when lookups or a reread exclude it from Progress", async () => {
	const show = (tapped: string[], reread: boolean) =>
		render(
			<ReadingEnd
				story={{
					id: "a",
					lang: "sk",
					series: "test",
					episode: 1,
					title: "Test",
					level: "A1",
					chapter: "",
					theme: "",
					createdAt: "",
					sentences: [],
					questions: [{ q: "?", options: ["yes", "no"], answer: 0 }],
					newWords: [],
					recap: "",
					coverage: 1,
					wordCount: 5,
					usage: { model: "test", steps: [] },
					drafts: 1,
				}}
				tapped={tapped}
				answers={[0]}
				outcome={{ xp: 5, correct: 1, total: 1, queued: [], reread }}
				practiceMs={30000}
				saving={false}
				failed={false}
				refused={false}
				onRetrySave={() => {}}
				onAgain={() => {}}
				onNext={() => {}}
				onOpenPart={() => {}}
				onShelf={() => {}}
				canWrite={false}
				unreadLeft={false}
			/>,
		);
	await show(["one", "two"], false);
	assert.equal(find("read-end-support")?.textContent, "Assisted first read · 2 lookups");
	assert.match(find("read-end-score")!.textContent!, /Only first reads without lookups/);
	await show([], true);
	assert.equal(find("read-end-support")?.textContent, "Reread · 0 lookups");
	await show([], false);
	assert.equal(find("read-end-support")?.textContent, "Independent first read · 0 lookups");
});

test("the lesson button and Enter use the first unfinished task with its review limit, then return to Today", async (t) => {
	let now = 100;
	t.mock.method(performance, "now", () => now);
	let repeats = 0;
	const tasks: PlanTask[] = [
		{ id: "lesson", title: "Lesson", line: "", minutes: 3, done: true, href: "/lesson?unit=gen" },
		{ id: "review", title: "Review", line: "", minutes: 2, done: false, href: "/review?limit=8&mode=baseline" },
		{ id: "listen", title: "Listen", line: "", minutes: 2, done: false, href: "/listen?count=5" },
	];
	const end = () =>
		render(
			<EndScreen
				mode="lesson"
				unit="gen"
				reps={[]}
				practiceMs={5000}
				score={{ correct: 0, total: 0, xp: 0, perfect: false }}
				recorded={{
					queued: [],
					summary: {
						todayXp: 20,
						dailyGoal: 50,
						bestBlitz: 0,
						next: "gen",
						units: [],
						streak: { days: 1, activeToday: true },
						plan: { tasks, minutes: 7, done: tasks.filter((task) => task.done).length, total: 3 },
					},
				}}
				onNext={() => assert.fail("unexpected lesson")}
				onAgain={() => repeats++}
				failed={false}
				retrying={false}
				onRetrySave={() => {}}
			/>,
		);
	await end();
	assert.match(find("lesson-next")!.textContent!, /Review/);
	await click("lesson-next");
	now += 1500;
	await act(async () => {
		window.dispatchEvent(Object.assign(new window.Event("keydown"), { key: "Enter" }));
	});
	await click("lesson-again");
	assert.equal(repeats, 1);
	for (const task of tasks) task.done = true;
	await end();
	await click("lesson-next");
	assert.deepEqual(destinations, [tasks[1]!.href, tasks[1]!.href, "/"]);
});

test("solo speaking shows practice time and makes clear pronunciation was unscored", async () => {
	await render(
		<SpeechDebriefView
			eyebrow="Solo"
			wpm={0}
			activeSec={65}
			xp={0}
			flow={null}
			targets={[]}
			transcript=""
			debrief={null}
		/>,
	);
	assert.match(document.body.textContent!, /1:05 of practice/);
	assert.match(document.body.textContent!, /Pronunciation unscored/);
});
