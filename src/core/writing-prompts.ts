export interface WritingPrompt {
	id: string;
	title: string;
	ask: string;
}

const PROMPTS = {
	"new-neighbor": [
		"Say hello",
		"A new neighbor knocks on your door. Say who you are, where you are from and one thing you like.",
	],
	"message-to-class": [
		"A first message",
		"You have joined a language class. Write a first message to the group and ask one question.",
	],
	"cafe-order": [
		"At the café",
		"You are meeting a friend at a café. Write what you want, what your friend wants and why.",
	],
	breakfast: ["Your breakfast", "Describe what you eat and drink in the morning, and what you never eat."],
	"your-street": ["Your street", "Describe the street you live on. What is there, and where is it?"],
	"way-home": ["The way home", "A friend is coming to visit. Explain how to get from the station to your place."],
	"family-photo": ["A family photo", "Describe three people in a family photo. Who are they, and what are they like?"],
	"someone-you-know": [
		"Someone you know well",
		"Write about one person you see often. What do they do, and what do they like?",
	],
	"normal-day": ["A normal day", "Describe a normal day, from the morning to the evening."],
	"free-saturday": ["A free Saturday", "You have a whole Saturday free. What do you do, where and with whom?"],
	yesterday: ["Yesterday", "What did you do yesterday? Write it in the order it happened."],
	"small-surprise": [
		"A small surprise",
		"Write about something that surprised you last week. Where were you, and what happened?",
	],
	"message-to-doctor": [
		"A message to the doctor",
		"You do not feel well. Write to the doctor's office. Say what hurts, since when, and ask for an appointment.",
	],
	"staying-healthy": ["Staying well", "What do you do to stay healthy, and what do you find hard?"],
	"shopping-list": ["Dinner for four", "You are cooking for four people. Write what you will buy, how much and where."],
	"wrong-size": ["The wrong size", "You bought something and it does not fit. Write a short message to the shop."],
	"weekend-plan": ["A plan for the weekend", "Suggest a plan to a friend. Say what you will do if the weather is bad."],
	"next-year": ["Next year", "Write about two things you will do next year, and why."],
	trip: ["A trip", "Write about a trip. How did you travel, and what did you see on the way?"],
	"directions-for-guest": [
		"A guest is on the way",
		"Tell a guest which train to take, where to get off and where to wait for you.",
	],
	"good-friend": ["A good friend", "Describe a good friend. What do they look like, and how do they make you feel?"],
	mood: ["How you feel today", "How do you feel today, and why? What would make the day better?"],
	"your-work": ["Your work", "Explain your work or your studies to someone who knows nothing about it."],
	"message-to-boss": [
		"A message to your boss",
		"You cannot come in tomorrow. Write to your boss, say why and suggest a solution.",
	],
	"strange-evening": ["A strange evening", "Tell a story that starts with a phone call in the evening."],
	childhood: ["When you were small", "Write about something you did often as a child, and one day that was different."],
	"change-one-thing": ["One change in your town", "What would you change in your town, and why would it help?"],
	"two-sides": [
		"For and against",
		"Is it better to live in a city or in a village? Give one reason for each side, then your opinion.",
	],
	complaint: [
		"A complaint",
		"Something you ordered came damaged. Write to the company, describe the problem and say what you want.",
	],
	"form-question": [
		"A question for the office",
		"You do not understand one part of a form. Write to the office and ask for help.",
	],
	"news-retold": ["The news, retold", "Pick one thing you read this week. Write what happened and who it concerns."],
	nature: ["A place in nature", "Describe a place in nature you know well, and how it changes during the year."],
	"formal-email": [
		"A formal email",
		"You want to rent a flat. Write to the owner, introduce yourself and ask two questions.",
	],
	"if-things-were-different": [
		"If you had known",
		"Write about a decision you would make differently today. What would have changed?",
	],
	"explain-an-idiom": [
		"An expression you like",
		"Explain an expression from your own language to a friend who has never heard it.",
	],
	"argue-a-point": ["Argue a point", "Should shops be closed on Sundays? Argue your side and answer one objection."],
	review: [
		"A short review",
		"Write about a film, a song or a podcast. What is it about, and who would you recommend it to?",
	],
	"follow-up": [
		"A reply to an article",
		"You read an article you do not agree with. Write a short reply to the author.",
	],
} as const satisfies Record<string, readonly [string, string]>;

type PromptId = keyof typeof PROMPTS;

const BY_CHAPTER: Readonly<Record<string, readonly PromptId[]>> = {
	hello: ["new-neighbor", "message-to-class"],
	cafe: ["cafe-order", "breakfast"],
	town: ["your-street", "way-home"],
	family: ["family-photo", "someone-you-know"],
	everyday: ["normal-day", "free-saturday"],
	yesterday: ["yesterday", "small-surprise"],
	health: ["message-to-doctor", "staying-healthy"],
	shopping: ["shopping-list", "wrong-size"],
	plans: ["weekend-plan", "next-year"],
	moving: ["trip", "directions-for-guest"],
	people: ["good-friend", "mood"],
	work: ["your-work", "message-to-boss"],
	stories: ["strange-evening", "childhood"],
	opinions: ["change-one-thing", "two-sides"],
	offices: ["complaint", "form-question"],
	world: ["news-retold", "nature"],
	nuance: ["formal-email", "if-things-were-different"],
	register: ["explain-an-idiom", "argue-a-point"],
	media: ["review", "follow-up"],
	"letters-and-sounds": ["new-neighbor"],
	"first-words": ["new-neighbor"],
	"who-i-am": ["message-to-class", "new-neighbor"],
	"my-family": ["family-photo", "someone-you-know"],
	"whose-is-it": ["family-photo", "someone-you-know"],
	"where-is-it": ["your-street"],
	"where-things-are": ["your-street", "way-home"],
	"what-i-want": ["cafe-order", "breakfast"],
	"no-and-questions": ["cafe-order", "breakfast"],
	having: ["someone-you-know", "normal-day"],
	counting: ["shopping-list"],
	"going-places": ["way-home", "trip"],
	"likes-and-needs": ["free-saturday", "breakfast"],
	"wants-and-plans": ["weekend-plan", "free-saturday"],
	"with-friends": ["free-saturday", "good-friend"],
	"do-it": ["directions-for-guest", "way-home"],
	"many-things": ["shopping-list", "your-street"],
	"some-things": ["shopping-list", "breakfast"],
	"many-places": ["trip", "nature"],
	comparing: ["two-sides", "good-friend"],
	"arriving-leaving": ["trip", "directions-for-guest"],
	"what-happened": ["small-surprise", "trip"],
	"at-the-doctor": ["message-to-doctor", "staying-healthy"],
	becoming: ["next-year", "childhood"],
	"would-you": ["wrong-size", "message-to-boss"],
	"asking-nicely": ["wrong-size", "message-to-boss"],
	"linking-ideas": ["change-one-thing", "mood"],
	"written-style": ["formal-email", "complaint"],
	"how-it-is-done": ["news-retold", "form-question"],
	"busy-doing": ["normal-day", "news-retold"],
	"they-say": ["news-retold", "follow-up"],
	"two-registers": ["formal-email", "explain-an-idiom"],
};

const ANYWHERE: readonly PromptId[] = ["normal-day", "someone-you-know", "small-surprise", "mood"];

export const FREE_PROMPT: WritingPrompt = {
	id: "free",
	title: "Write about anything",
	ask: "A message, a story, a note to yourself. Whatever you would like to say.",
};

export const MISSED_WORDS_PROMPT_ID = "missed-words";

export function writingPrompt(id: string): WritingPrompt | undefined {
	if (id === FREE_PROMPT.id) return FREE_PROMPT;
	const found = Object.entries(PROMPTS).find(([key]) => key === id);
	return found ? { id, title: found[1][0], ask: found[1][1] } : undefined;
}

export function promptsForChapter(chapter: string, turn: number): WritingPrompt[] {
	const ids = BY_CHAPTER[chapter] ?? ANYWHERE;
	const first = ((turn % ids.length) + ids.length) % ids.length;
	return [...ids.slice(first), ...ids.slice(0, first)].map((id) => writingPrompt(id)!);
}
