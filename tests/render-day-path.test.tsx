import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DayPath, type PlanStep } from "../components/day-path.tsx";
import type { DayLanguage, PlanTask } from "../src/core/index.ts";

function group(english: string, ids: PlanTask["id"][], done = 0) {
	const id = english.toLowerCase();
	const tasks = ids.map((kind, index) => ({ id: kind, title: kind, line: "", minutes: 3, done: index < done }));
	const lang: DayLanguage = {
		id,
		english,
		endonym: english,
		running: true,
		minutes: 15,
		practiced: 0,
		setUp: true,
		tasks,
	};
	return {
		lang,
		steps: tasks.map((task) => ({ key: id + "-" + task.id, lang, task, done: task.done, minutes: task.minutes })),
	};
}

function render(groups: ReturnType<typeof group>[]) {
	const steps = groups.flatMap((g) => g.steps);
	const up: PlanStep | null = steps.find((step) => !step.done) ?? null;
	return renderToStaticMarkup(
		<DayPath
			groups={groups.length > 1 ? groups : null}
			steps={steps}
			up={up}
			busy={false}
			onStart={() => {}}
			renderNext={(step) => <strong>{step.key}</strong>}
		/>,
	);
}

describe("Today's task list", () => {
	it("puts the first unfinished language first and previews the remaining activities", () => {
		const html = render([
			group("Slovak", ["review"], 1),
			group("Russian", ["lesson", "listen"]),
			group("Estonian", ["read", "speak", "words"]),
		]);
		assert.match(
			html,
			/plan-lang-russian.*<strong>russian-lesson<\/strong>.*plan-russian-listen.*plan-lang-slovak.*plan-lang-estonian/,
		);
		assert.match(html, /Read · Speak · \+1/);
		assert.equal(html.match(/data-next="true"/g)?.length, 1);
	});

	it("shows the next two tasks and counts only the hidden ones", () => {
		const html = render([group("Slovak", ["review", "listen", "lesson", "read"], 1)]);
		assert.match(html, /<strong>slovak-listen<\/strong>/);
		assert.match(html, /plan-slovak-lesson/);
		assert.match(html, /id="plan-path-plan-later"[^>]+inert[^>]*>.*plan-slovak-read/);
		assert.match(html, /id="plan-path-plan-done"[^>]+inert[^>]*>.*plan-slovak-review/);
		assert.match(html, /Show 1 more task/);
	});

	it("keeps completed languages reachable without suggesting another task", () => {
		const html = render([group("Russian", ["listen"], 1), group("Estonian", ["review"], 1)]);
		assert.doesNotMatch(html, /data-next|more tasks/);
		assert.match(html, /aria-controls="plan-path-russian"/);
		assert.match(html, /plan-estonian-review/);
	});
});
