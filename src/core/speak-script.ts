import cafe from "../../curriculum/slovak/scenes/cafe.json";
import colleague from "../../curriculum/slovak/scenes/colleague.json";
import doctor from "../../curriculum/slovak/scenes/doctor.json";
import family from "../../curriculum/slovak/scenes/family.json";
import film from "../../curriculum/slovak/scenes/film.json";
import flat from "../../curriculum/slovak/scenes/flat.json";
import hotel from "../../curriculum/slovak/scenes/hotel.json";
import news from "../../curriculum/slovak/scenes/news.json";
import restaurant from "../../curriculum/slovak/scenes/restaurant.json";
import shop from "../../curriculum/slovak/scenes/shop.json";
import station from "../../curriculum/slovak/scenes/station.json";
import way from "../../curriculum/slovak/scenes/way.json";
import etCafe from "../../curriculum/estonian/scenes/cafe.json";
import etDoctor from "../../curriculum/estonian/scenes/doctor.json";
import etShop from "../../curriculum/estonian/scenes/shop.json";
import etStation from "../../curriculum/estonian/scenes/station.json";
import etWay from "../../curriculum/estonian/scenes/way.json";
import ruCafe from "../../curriculum/russian/scenes/cafe.json";
import ruDoctor from "../../curriculum/russian/scenes/doctor.json";
import ruShop from "../../curriculum/russian/scenes/shop.json";
import ruStation from "../../curriculum/russian/scenes/station.json";
import ruWay from "../../curriculum/russian/scenes/way.json";

export interface SceneOption {
	text?: string;
	sk?: string;
	correct?: boolean;
	lemmas?: string[];
	why?: string;
}

export function sceneOptionText(option: SceneOption): string {
	return option.text ?? option.sk ?? "";
}

export function tutorLineText(tutor: ScriptTurn["tutor"]): string {
	return tutor.text ?? tutor.sk ?? "";
}

export interface ScriptTurn {
	exam?: boolean;
	tutor: { text?: string; sk?: string; en: string };
	options: SceneOption[];
}

export interface SceneScript {
	scene: string;
	turns: ScriptTurn[];
}

const RAW_BY_LANGUAGE: Record<string, SceneScript[]> = {
	slovak: [cafe, colleague, doctor, family, film, flat, hotel, news, restaurant, shop, station, way].map(
		(script) => script as SceneScript,
	),
	russian: [ruCafe, ruDoctor, ruShop, ruStation, ruWay].map((script) => script as SceneScript),
	estonian: [etCafe, etDoctor, etShop, etStation, etWay].map((script) => script as SceneScript),
};

const BY_SCENE_BY_LANGUAGE = new Map(
	Object.entries(RAW_BY_LANGUAGE).map(([lang, scripts]) => [
		lang,
		new Map(scripts.map((script) => [script.scene, script])),
	]),
);

export function scriptFor(sceneId: string, lang: string = "slovak"): SceneScript | undefined {
	return BY_SCENE_BY_LANGUAGE.get(lang)?.get(sceneId);
}

interface ScriptGrade {
	correct: boolean;
	right: string;
	explanation?: string;
}

export function grade(script: SceneScript, turn: number, choice: number): ScriptGrade | undefined {
	const t = script.turns[turn];
	if (!t) return undefined;
	const picked = t.options[choice];
	if (!picked) return undefined;
	if (picked.correct) return { correct: true, right: sceneOptionText(picked) };
	const right = t.options.find((o) => o.correct);
	return { correct: false, right: right ? sceneOptionText(right) : "", explanation: picked.why };
}
