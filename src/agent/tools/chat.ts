import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { defineTool, toolRecord } from "../define-tool.ts";
import { readTool } from "./read.ts";
import { sourceTools, type SourceToolContext } from "./sources.ts";
import { languageTools, type ReviewSeam } from "./language.ts";
import type { ChatAnswer } from "../../core/chat-answers.ts";
import { allUnits, isUnitId } from "../../core/lesson.ts";

export interface ChatAnswerSeam {
	record(answer: Omit<ChatAnswer, "at" | "chatId">): void;
}

export interface ChatDrawingSeam {
	draw(brief: string, signal?: AbortSignal): Promise<string | null>;
}

export interface ChatToolContext {
	review?: ReviewSeam;
	answers?: ChatAnswerSeam;
	sources?: SourceToolContext;
	drawing?: ChatDrawingSeam;
}

const DRAWING_LIMIT_MS = 5 * 60_000;

const pose = defineTool({
	name: "pose",
	description:
		"Commit the answer to the question your reply ends on. Call it after the text, as the last call of the turn (after `grade` when there is one); the turn ends with it. The learner never sees this call.",
	parameters: Type.Object({
		answer: Type.String({
			minLength: 1,
			description:
				"The exact answer you expect, in the target language, committed before the learner answers. Check any form you are not sure of before you write the question.",
		}),
		accept: Type.Optional(
			Type.String({
				description: 'Other answers that are also fully correct, in quotes like every value, separated by " | ".',
			}),
		),
		focus: Type.String({
			minLength: 1,
			description:
				'What the question tests, in a few plain words with grammar in full words, never abbreviated ("the feminine accusative of this", "the locative after v").',
		}),
	}),
	inOrder: true,
	run: () => "Committed.",
});

function gradeTool(answers: ChatAnswerSeam | undefined): AgentTool<any> {
	const units = allUnits().map((unit) => `${unit.id}: ${unit.title}`);
	return defineTool({
		name: "grade",
		description:
			"Record what the learner wrote. Call it after your text and before `pose`: once for each answer to a question you posed, a second try included, and once for each clear mistake in a message they wrote on their own (`unprompted`). The learner never sees this call.",
		parameters: Type.Object({
			verdict: Type.Union(
				[Type.Literal("right"), Type.Literal("slip"), Type.Literal("wrong"), Type.Literal("dont_know")],
				{
					description:
						"right: the committed answer or an accepted one. slip: the right form with a spelling or accent slip. wrong: another form or word. dont_know: the learner gave up or asked for the answer.",
				},
			),
			given: Type.String({
				description: "What the learner wrote, verbatim. When unprompted, only the words with the mistake.",
			}),
			expected: Type.String({
				minLength: 1,
				description: "The committed answer from the pose. When unprompted, the same words corrected.",
			}),
			focus: Type.String({
				minLength: 1,
				description: "The pose's focus. When unprompted, what the correction turns on, in the same plain words.",
			}),
			hinted: Type.Optional(Type.Boolean({ description: "True when a hint was given before this answer." })),
			unprompted: Type.Optional(
				Type.Boolean({
					description:
						"True for a mistake in a message the learner wrote on their own in the target language, not in an answer to your question. Only `slip` or `wrong`, and only when the checker, the dictionary or the reference confirms it.",
				}),
			),
			unit: Type.Optional(
				Type.String({
					description: `The id of the course unit this tested, when it is one of these (id: title): ${units.join("; ")}. Leave it out for vocabulary, meaning, or anything else.`,
				}),
			),
		}),
		inOrder: true,
		run: ({ verdict, given, expected, focus, hinted, unprompted, unit }) => {
			const mistake = verdict === "slip" || verdict === "wrong";
			if (unprompted && !mistake) return "Nothing to record: only a mistake is recorded from an unprompted message.";
			answers?.record({
				verdict,
				given,
				expected,
				focus,
				hinted: hinted === true,
				...(unprompted ? { unprompted } : {}),
				...(isUnitId(unit) ? { unit } : {}),
			});
			return "Recorded.";
		},
	});
}

type ChatDrawing = { svg: string } | { failed: true };

function drawTool(drawing: ChatDrawingSeam): AgentTool<any> {
	return defineTool({
		name: "draw",
		description:
			"Ask for one drawing under the reply you just wrote. Call it after the text, with the other record calls; a drawer makes it while the learner reads.",
		parameters: Type.Object({
			brief: Type.String({
				minLength: 1,
				description:
					"What the picture shows in a few words, its layout, and the forms it labels with their meanings, all from your reply. Never the answer to your question.",
			}),
		}),
		limitMs: DRAWING_LIMIT_MS,
		run: async ({ brief }, { signal }) => {
			const svg = await drawing.draw(brief, signal).catch((error: unknown) => {
				if (signal.aborted) throw error;
				return null;
			});
			const details: ChatDrawing = svg ? { svg } : { failed: true };
			return {
				text: svg ? `Drawn under the reply: ${brief}` : "The drawing could not be made; the reply stands without it.",
				details,
			};
		},
	});
}

export function chatTools(ctx: ChatToolContext): Record<string, AgentTool<any>> {
	const sources = ctx.sources ? sourceTools(ctx.sources) : null;
	const enabledSources = sources
		? (["research", "pdf"] as const)
				.filter((name) => ctx.sources?.enabled?.[name] !== false)
				.map((name) => sources[name])
		: [];
	return toolRecord([
		pose,
		gradeTool(ctx.answers),
		readTool,
		...enabledSources,
		...languageTools(ctx.review),
		...(ctx.drawing ? [drawTool(ctx.drawing)] : []),
	]);
}
