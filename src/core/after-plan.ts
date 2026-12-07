interface AfterPlanVideo {
	id: string;
	title: string;
	minutes: number;
}

export interface AfterPlanStep {
	kind: "watch" | "listen";
	title: string;
	line: string;
	minutes: number;
	href: string;
}

export interface AfterPlan {
	step: AfterPlanStep;
	find: string | null;
}

export function afterPlan(input: { video?: AfterPlanVideo; listensToday: number; listenMinutes: number }): AfterPlan {
	if (input.video) {
		return {
			step: {
				kind: "watch",
				title: `Watch: ${input.video.title}`,
				line: "A video you added, line by line: listen first, then reveal",
				minutes: input.video.minutes,
				href: `/watch?id=${input.video.id}`,
			},
			find: null,
		};
	}
	return {
		step: {
			kind: "listen",
			title: input.listensToday > 0 ? "Listen: ten more sentences" : "Listen: ten sentences",
			line: "New sentences you can follow, heard first and typed",
			minutes: input.listenMinutes,
			href: "/listen",
		},
		find: "/watch",
	};
}
