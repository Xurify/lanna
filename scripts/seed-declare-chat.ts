/**
 * Seeds one chat for each Declare-widget fence, for screenshots of
 * the practice widget (public/declare/):
 *
 *   LANNA_DATA_DIR=<an empty folder> tsx scripts/seed-declare-chat.ts
 *
 * The quiz, order and match fences (the tutor's data for a fixed drill) and a
 * "declare" fence (a full Declare program). Start the app against the same folder
 * (LANNA_DATA_DIR=<folder> npm run dev) and open the chats.
 *
 * Refuses a folder that already has chats, so it can never touch your own
 * sessions.
 */

import fs from "node:fs";
import path from "node:path";
import type { LannaMessage } from "../src/core/chat-messages.ts";

const dir = process.env.LANNA_DATA_DIR;
if (!dir) {
	console.error(
		"Set LANNA_DATA_DIR to an empty folder first: this script seeds demo chats and must not touch your real data.",
	);
	process.exit(1);
}

const { createChat, listChats, stores, titleFromPrompt } = await import("../src/server");
const { newMessageId, newUserMessage } = await import("../src/core/chat-messages.ts");

if (listChats().length > 0) {
	console.error(
		`${dir} already has chats. This script only seeds an empty folder; use a new one (npm run dev:sandbox makes one).`,
	);
	process.exit(1);
}

const drill = fs.readFileSync(new URL("../public/declare/widgets/ins-drill.declare", import.meta.url), "utf-8");
const quizRows = [
	{
		title: "The instrumental",
		rows: [
			{
				sentence: "Ideš s ___.",
				gloss: "You are going with a friend.",
				options: ["kamaráta", "kamarátom", "kamaráti"],
				answer: 1,
				full: "s kamarátom",
				meaning: "with a friend",
				hint: "s takes the instrumental",
			},
			{
				sentence: "Ide do kina s ___.",
				gloss: "She is going to the cinema with a friend (a girl).",
				options: ["kamarátky", "kamarátke", "kamarátkou"],
				answer: 2,
				full: "s kamarátkou",
				meaning: "with a friend (a girl)",
				hint: "kamarátka is feminine in -a: -ou",
			},
			{
				sentence: "Auto stojí pred ___.",
				gloss: "The car stands in front of the house.",
				options: ["domom", "domu", "dom"],
				answer: 0,
				full: "pred domom",
				meaning: "in front of the house",
				hint: "pred takes the instrumental",
			},
			{
				sentence: "Hovorím so ___.",
				gloss: "I am talking with my sister.",
				options: ["sestrou", "sestru", "sestre"],
				answer: 0,
				full: "so sestrou",
				meaning: "with my sister",
				hint: "sestra is feminine in -a: -ou",
			},
		],
	},
];

const assistant = (text: string) =>
	({
		id: newMessageId(),
		role: "assistant",
		content: [{ type: "text", text }],
		api: "openai-completions",
		provider: "openai",
		model: "seed",
		usage: {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 0,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason: "stop",
		timestamp: Date.now(),
	}) as unknown as LannaMessage;

const quiz = createChat(titleFromPrompt("Instrumental drill"), "chat");
stores.chatStore.saveMessages(quiz.id, [
	newUserMessage("Quiz me on the instrumental."),
	assistant("A quick drill on the same choice:\n\n```quiz\n" + JSON.stringify(quizRows[0], null, 2) + "\n```"),
]);

const orderRows = {
	title: "Where the pronoun goes",
	rows: [
		{
			words: ["Zajtra", "ti", "zavolám."],
			extra: ["ťa"],
			meaning: "I will call you tomorrow.",
			hint: "ti sits in second place",
		},
		{ words: ["Včera", "som", "ho", "videl."], meaning: "I saw him yesterday.", hint: "som comes before ho" },
		{ words: ["Nemám", "čas."], extra: ["nie"], meaning: "I don't have time." },
	],
};
const order = createChat(titleFromPrompt("Word order drill"), "chat");
stores.chatStore.saveMessages(order.id, [
	newUserMessage("Drill me on where the short pronouns go."),
	assistant("Build each sentence:\n\n```order\n" + JSON.stringify(orderRows, null, 2) + "\n```"),
]);

const matchRows = {
	title: "The instrumental after prepositions",
	rows: [
		{ left: "s kamarátom", right: "with a friend" },
		{ left: "pred domom", right: "in front of the house" },
		{ left: "so sestrou", right: "with my sister" },
		{ left: "za mestom", right: "outside the town" },
		{ left: "nad stolom", right: "above the table" },
	],
};
const match = createChat(titleFromPrompt("Matching drill"), "chat");
stores.chatStore.saveMessages(match.id, [
	newUserMessage("Test me on these phrases."),
	assistant("Match each phrase to its meaning:\n\n```match\n" + JSON.stringify(matchRows, null, 2) + "\n```"),
]);

const program = createChat(titleFromPrompt("Declare program widget"), "chat");
stores.chatStore.saveMessages(program.id, [
	newUserMessage("Can you make me a small interactive drill?"),
	assistant("Here is one as a full Declare program:\n\n```declare\n" + drill + "\n```"),
]);

console.log(`Seeded the quiz, order, match and declare chats into ${dir}`);
fs.writeFileSync(
	path.join(dir, "declare-chats.json"),
	JSON.stringify({ quiz: quiz.id, order: order.id, match: match.id, program: program.id }),
);
