import assert from "node:assert/strict";
import { test } from "node:test";
import {
	calculateSelfTalkXp,
	findUsedSuggestedWords,
	getSelfTalkPromptById,
	ownTopicId,
	SELF_TALK_BASE_XP,
	SELF_TALK_BONUS_XP,
} from "../src/core/self-talk.ts";

test("self-talk XP rewards effort above the noise floor and caps at the target bonus", () => {
	assert.deepEqual(calculateSelfTalkXp(5, 60), { xp: 0, metTarget: false });

	const partial = calculateSelfTalkXp(30, 60);
	assert.ok(partial.xp >= 5 && partial.xp <= SELF_TALK_BASE_XP);
	assert.equal(partial.metTarget, false);

	assert.deepEqual(calculateSelfTalkXp(60, 60), { xp: SELF_TALK_BASE_XP + SELF_TALK_BONUS_XP, metTarget: true });
	assert.deepEqual(calculateSelfTalkXp(90, 60), { xp: SELF_TALK_BASE_XP + SELF_TALK_BONUS_XP, metTarget: true });
});

test("findUsedSuggestedWords matches inflected Slovak stems in transcripts", () => {
	const prompt = getSelfTalkPromptById("around-room")!;
	const recognized = findUsedSuggestedWords(
		"Okolo seba vidím veľký stôl a stolička je pri okne.",
		prompt.suggestedWords,
	).map((word) => word.sk);

	assert.ok(recognized.includes("stôl"));
	assert.ok(recognized.includes("stolička"));
	assert.ok(recognized.includes("veľký"));
	assert.ok(recognized.includes("okno"));
	assert.ok(!recognized.includes("dvere"));
});

test("ownTopicId builds custom prompts and ignores malformed percent-encoded ids", () => {
	const id = ownTopicId("  Môj víkend na horách  ");
	const prompt = getSelfTalkPromptById(id);
	assert.equal(prompt?.title, "Môj víkend na horách");
	assert.equal(prompt?.category, "own");
	assert.equal(getSelfTalkPromptById("own:%E0%A4%A"), undefined);
});
