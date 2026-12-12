import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DayPath, type PlanStep } from "../components/day-path.tsx";
import { DaySplit } from "../components/day-split.tsx";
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

describe("Today's plan in session controls", () => {
	function split(steps: Pick<PlanStep, "done" | "minutes">[]) {
		const day = { minutes: 90, practiced: 7, languages: [group("Slovak", []).lang] };
		return renderToStaticMarkup(<DaySplit day={day} steps={steps} onCancel={() => {}} onSaved={() => {}} />);
	}

	it("keeps the task estimate separate from logged time and the available time", () => {
		const steps = Array.from({ length: 22 }, (_, i) => ({ minutes: i === 0 ? 8 : 3, done: false }));
		const html = split(steps);
		assert.match(html, /22 tasks · about 71 min/);
		assert.match(html, /Time available/);
		assert.match(html, /90 min/);
		assert.doesNotMatch(html, /0 of 22|tasks done/);
		steps[0]!.done = true;
		assert.match(split(steps), /1 of 22 tasks done · about 63 min left/);
	});

	it("uses the visible tasks and drops the estimate when the plan is finished", () => {
		const steps = [{ minutes: 4, done: false }];
		assert.match(split(steps), /1 task · about 4 min/);
		steps[0]!.done = true;
		assert.doesNotMatch(split(steps), /plan-summary|0 min left/);
		assert.doesNotMatch(split([]), /plan-summary/);
	});
});
