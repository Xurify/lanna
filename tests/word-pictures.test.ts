import assert from "node:assert/strict";
import { test } from "node:test";
import { SCENE_SETS, pictureFor } from "../src/core/word-pictures.ts";

const sceneOf = (unit: string, lemma: string) => {
	const picture = pictureFor(unit, lemma);
	return picture?.kind === "scene" ? `${picture.set}:${picture.scene}` : undefined;
};

const shows = (unit: string, lemma: string, english: string) => pictureFor(unit, lemma, english)?.kind === "scene";

test("pictureFor resolves paints for color units and keeps words scoped to their own units", () => {
	assert.deepEqual(pictureFor("lx-colours", "červený"), { kind: "paint", paint: "red" });
	assert.deepEqual(pictureFor("lx-words-colors", "голубой"), { kind: "paint", paint: "lightblue" });
	assert.equal(pictureFor("lx-colours", "farba"), undefined);

	assert.equal(sceneOf("lx-weather", "dážď"), "weather:rain");
	assert.equal(sceneOf("lx-words-weather", "дождь"), "weather:rain");
	assert.equal(sceneOf("lx-words-weather", "vihm"), "weather:rain");
	assert.equal(sceneOf("lx-words-weather", "Снег"), "weather:snow");

	assert.equal(pictureFor("lx-nature", "slnko"), undefined);
	assert.equal(pictureFor("lx-meals", "chlieb"), undefined);
	assert.equal(pictureFor("lx-food", "ryba"), undefined);
	assert.equal(pictureFor("lx-weather", "strom"), undefined);
	assert.equal(pictureFor("lx-words-food", "лес"), undefined);
	assert.equal(pictureFor("lx-words-travel", "meri"), undefined);
	assert.equal(pictureFor("lx-words-travel", "tee"), undefined);
	assert.equal(pictureFor("lx-cafe", "káva"), undefined);
	assert.equal(pictureFor("lx-city", "dom"), undefined);
	assert.equal(pictureFor("lx-words-food", "стол"), undefined);
});

test("no word in a unit is mapped by two picture sets", () => {
	for (const unit of new Set(SCENE_SETS.flatMap((set) => set.units))) {
		const words = SCENE_SETS.filter((set) => set.units.includes(unit)).flatMap((set) => Object.keys(set.of));
		assert.equal(new Set(words).size, words.length, unit);
	}
});

test("food, weather, and home scenes show only when the English sentence names the drawn thing", () => {
	assert.equal(pictureFor("lx-words-food", "muna", "Mary kicked Tom in the nuts.")?.kind, undefined);
	assert.deepEqual(pictureFor("lx-words-food", "muna", "I had two eggs for breakfast."), {
		kind: "scene",
		set: "food",
		scene: "egg",
	});
	assert.equal(pictureFor("lx-drinks", "čaj", "The team ate a steak."), undefined);
	assert.equal(pictureFor("lx-drinks", "čaj", "Would you like some tea?")?.kind, "scene");
	assert.equal(pictureFor("lx-weather", "dážď", "It is raining again.")?.kind, "scene");
	assert.equal(pictureFor("lx-colours", "červený", "Anything at all.")?.kind, "paint");

	assert.ok(shows("lx-home", "dom", "Our house is small."));
	assert.ok(!shows("lx-words-home", "дом", "Where's home?"));
	assert.ok(!shows("lx-words-home", "дом", "The lighthouse is far."));
	assert.ok(shows("lx-home", "dvere", "Please shut the doors."));
	assert.ok(!shows("lx-home", "dvere", "We played outdoors."));
	assert.ok(!shows("lx-home", "dvere", "The doorbell rang."));
	assert.ok(shows("lx-meals", "stôl", "This table is heavy."));
	assert.ok(!shows("lx-words-home", "стол", "This is a desk."));
	assert.ok(!shows("lx-meals", "stôl", "Check the timetable."));
	assert.ok(!shows("lx-words-home", "стул", "She is the chairman."));
	assert.ok(!shows("lx-home", "posteľ", "The bedroom is upstairs."));
	assert.ok(!shows("lx-words-home", "võti", "Type it on the keyboard."));
	assert.ok(shows("lx-words-home", "диван", "Lie down on the couch."));
	assert.ok(shows("lx-words-home", "шкаф", "Open the wardrobe."));
	assert.equal(pictureFor("lx-words-home", "шкаф", "The cups are in the cupboard."), undefined);
});

test("nature, animal, body, transport, and clothes scenes reject idioms, verbs, and compound false positives", () => {
	assert.ok(shows("lx-nature", "strom", "Plant a tree."));
	assert.ok(!shows("lx-nature", "strom", "We sat in the treehouse."));
	assert.ok(shows("lx-words-nature", "mets", "We got lost in the woods."));
	assert.ok(!shows("lx-nature", "les", "We took a walk in the wood."));
	assert.ok(!shows("lx-nature", "hora", "Podgorica is the capital of Montenegro."));
	assert.ok(!shows("lx-nature", "rieka", "We walked along the riverside."));
	assert.ok(!shows("lx-nature", "more", "We collected seashells."));
	assert.ok(!shows("lx-words-nature", "meri", "Seattle is far."));
	assert.ok(!shows("lx-nature", "kvet", "Water the flowerpot."));
	assert.ok(!shows("lx-animals", "pes", "I ate a hotdog."));
	assert.ok(!shows("lx-animals", "mačka", "Look in the catalog."));
	assert.ok(!shows("lx-animals", "kôň", "The car has 90 horsepower."));
	assert.ok(!shows("lx-animals", "krava", "He is a cowboy."));
	assert.equal(pictureFor("lx-animals", "ryba", "The weather was fine, so we went fishing."), undefined);
	assert.equal(pictureFor("lx-animals", "ryba", "Fish swim.")?.kind, "scene");

	assert.ok(shows("lx-body", "ruka", "Your hand is as cold as ice."));
	assert.ok(!shows("lx-body", "ruka", "Tom's arm hurts."));
	assert.ok(!shows("lx-words-health", "рука", "Use what is at hand."));
	assert.ok(!shows("lx-words-health", "рука", "He is very handsome."));
	assert.ok(shows("lx-words-health", "спина", "My back hurts."));
	assert.ok(!shows("lx-words-health", "спина", "Come back soon."));
	assert.ok(!shows("lx-words-health", "спина", "Sit in the back seat."));
	assert.ok(shows("lx-body", "srdce", "Here is my heart."));
	assert.ok(!shows("lx-words-health", "сердце", "She learned the poem by heart."));
	assert.ok(shows("lx-words-health", "лицо", "Go wash your face."));
	assert.ok(!shows("lx-words-health", "лицо", "We must face the facts."));
	assert.ok(!shows("lx-body", "zub", "I've got a toothache."));
	assert.ok(!shows("lx-words-health", "глаз", "It's an eyesore."));
	assert.ok(!shows("lx-body", "ucho", "We got up early."));
	assert.ok(!shows("lx-words-health", "kõht", "Right now, I'm not hungry."));

	assert.ok(shows("lx-transport", "auto", "This car is black."));
	assert.ok(!shows("lx-transport", "auto", "Send me a card."));
	assert.ok(!shows("lx-transport", "autobus", "That's none of your business."));
	assert.ok(shows("lx-transport", "vlak", "Our train stopped suddenly."));
	assert.ok(!shows("lx-transport", "vlak", "I train every morning."));
	assert.ok(!shows("lx-transport", "lietadlo", "Mars is a planet."));
	assert.ok(!shows("lx-words-clothes", "рубашка", "Tom is shirtless."));
	assert.ok(shows("lx-clothes", "šaty", "Where did you buy that dress?"));
	assert.ok(!shows("lx-clothes", "šaty", "She got dressed quickly."));
	assert.ok(!shows("lx-clothes", "kabát", "Take your raincoat."));
	assert.ok(!shows("lx-words-clothes", "шапка", "Paris is the capital of France."));
	assert.ok(!shows("lx-words-clothes", "сумка", "Where is the baggage claim?"));
});
