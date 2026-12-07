export type TranslationEngine = "deepl" | "google" | "mymemory";

export function translationEngineLabel(engine: TranslationEngine | undefined): string {
	switch (engine) {
		case "deepl":
			return "DeepL";
		case "google":
			return "Google";
		case "mymemory":
			return "MyMemory";
		default:
			return "Translator";
	}
}
