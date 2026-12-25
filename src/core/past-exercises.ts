import type { AssistantMessage, ToolResultMessage } from "@earendil-works/pi-ai";
import type { LannaMessage } from "./chat-messages.ts";

export interface PastExercise {
	heading: string;
	text: string;
}

interface QuestionResult {
	questionText?: unknown;
	correct?: unknown;
	dontKnow?: unknown;
	dismissed?: unknown;
	answers?: unknown;
	other?: unknown;
	text?: unknown;
	note?: unknown;
}

const QUESTION_HEADINGS: Record<string, string> = {
	quiz: "Quiz",
	probe: "First check",
	recall: "Recall",
	explain: "In your own words",
	ask_user_question: "Question",
};

const OUTCOMES: Record<string, string> = {
	solved: "Solved",
	solvedWithHints: "Solved with hints",
	movedOn: "Moved on",
	surrendered: "Gave up",
};

export function isRetiredExercise(toolName: string): boolean {
	return toolName in QUESTION_HEADINGS || toolName === "problem" || toolName === "conclude";
}

export function pastExercise(
	call: { name: string; arguments: unknown },
	result: ToolResultMessage | undefined,
	earlier: readonly LannaMessage[],
): PastExercise | null {
	if (result?.isError) return null;
	const input = (call.arguments ?? {}) as Record<string, unknown>;
	if (call.name === "problem") return problemPosed(input);
	if (call.name === "conclude") return problemClosed(input, lastProblemIn(earlier));
	const heading = QUESTION_HEADINGS[call.name];
	return heading && result ? questionAnswered(heading, (result.details ?? {}) as QuestionResult) : null;
}

function problemPosed(input: Record<string, unknown>): PastExercise | null {
	const statement = written(input.statement);
	return statement ? { heading: "Exercise", text: statement } : null;
}

function problemClosed(input: Record<string, unknown>, problem: Record<string, unknown>): PastExercise {
	if (input.outcome === "dismissed") return { heading: "Exercise closed", text: "Skipped." };
	const outcome = OUTCOMES[written(input.outcome)] ?? "Finished";
	const solution = written(problem.modelSolution) || written(input.solutionReveal);
	return {
		heading: "Exercise closed",
		text: paragraphs([`**${outcome}.** ${written(input.verdict)}`, solution && `**Model answer**`, solution]),
	};
}

function questionAnswered(heading: string, result: QuestionResult): PastExercise {
	const note = written(result.note);
	return {
		heading,
		text: paragraphs([written(result.questionText), answerLine(result), note && `*Your thinking: ${note}*`]),
	};
}

function answerLine(result: QuestionResult): string {
	if (result.dismissed === true) return "Skipped.";
	if (result.dontKnow === true) return "You did not know.";
	if (typeof result.correct === "boolean") return result.correct ? "You got it right." : "You got it wrong.";
	const chosen = Array.isArray(result.answers) ? result.answers.map(written) : [];
	const given = written(result.text) || [...chosen, written(result.other)].filter(Boolean).join(", ");
	return given && `You answered: ${given}`;
}

function lastProblemIn(messages: readonly LannaMessage[]): Record<string, unknown> {
	const posed = messages
		.filter((message): message is LannaMessage & AssistantMessage => message.role === "assistant")
		.flatMap((message) => message.content)
		.findLast((block) => block.type === "toolCall" && block.name === "problem");
	return posed?.type === "toolCall" ? ((posed.arguments ?? {}) as Record<string, unknown>) : {};
}

function written(value: unknown): string {
	return typeof value === "string" ? value.trim() : "";
}

function paragraphs(parts: readonly string[]): string {
	return parts
		.map((part) => part.trim())
		.filter(Boolean)
		.join("\n\n");
}
