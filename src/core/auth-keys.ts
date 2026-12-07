export interface AuthKeyInfo {
	id: string;
	label: string;
	description: string;
	docsUrl: string;
	plain?: boolean;
}

// Cloudflare's token template URL matches each key against a permission group and drops what it cannot resolve
// (developers.cloudflare.com/fundamentals/api/how-to/account-owned-token-template).
// Workers R2 Storage Edit reads and writes the bucket; Account Settings Read finds the account.
const CLOUDFLARE_R2_PERMISSIONS = [
	{ key: "workers_r2", type: "edit" },
	{ key: "account_settings", type: "read" },
];

export const CLOUDFLARE_TOKEN_URL = `https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=${encodeURIComponent(
	JSON.stringify(CLOUDFLARE_R2_PERMISSIONS),
)}&accountId=${encodeURIComponent("*")}&zoneId=all&name=${encodeURIComponent("Lanna backup")}`;

export const AUTH_KEYS: readonly AuthKeyInfo[] = [
	{
		id: "ELEVENLABS_API_KEY",
		label: "ElevenLabs",
		description:
			"Premium speech for the language you are learning (first tier of the TTS cascade). Without it the app uses free Edge voices.",
		docsUrl: "https://elevenlabs.io/app/settings/api-keys",
	},
	{
		id: "DEEPGRAM_API_KEY",
		label: "Deepgram",
		description: "Speech-to-text key for dictation — needs ≥ Member permission in the Deepgram console to mint tokens.",
		docsUrl: "https://console.deepgram.com/",
	},
	{
		id: "AZURE_SPEECH_KEY",
		label: "Azure Speech",
		description:
			"Pronunciation assessment for Speak and Speed: a sound-level score for every line you say (most European languages are covered). Needs the region below too. Without it, clarity is judged from the words speech-to-text could make out.",
		docsUrl: "https://portal.azure.com/#create/Microsoft.CognitiveServicesSpeechServices",
	},
	{
		id: "AZURE_SPEECH_REGION",
		label: "Azure Speech region",
		description: "The region of your Azure Speech resource, e.g. westeurope or germanywestcentral.",
		docsUrl: "https://learn.microsoft.com/azure/ai-services/speech-service/regions",
		plain: true,
	},
	{
		id: "PHONIC_API_KEY",
		label: "Phonic",
		description:
			"Live talk, on one of its two engines: full-duplex speech with the tutor, where you and the tutor can interrupt each other. Your OpenAI key works as well. During a call your microphone audio goes to that engine; the transcript and the report stay on this computer. Without either key, Rehearse and the turn-by-turn scene still work.",
		docsUrl: "https://phonic.ai/",
	},
	{
		id: "DEEPL_API_KEY",
		label: "DeepL",
		description:
			"Translates the words and phrases you look up in Hybrid and Translator modes, ahead of Google Translate. A Free key (ending in :fx) covers 500,000 characters a month.",
		docsUrl: "https://www.deepl.com/your-account/keys",
	},
	{
		id: "CONTEXT_API_KEY",
		label: "Context",
		description:
			"Web-search engine for the researcher sub-agent (agent-focused search API with highlights and content). Setting the key activates it.",
		docsUrl: "https://context.dev/signup",
	},
	{
		id: "TAVILY_API_KEY",
		label: "Tavily",
		description:
			"Web-search engine for the researcher sub-agent (AI-native search API). Setting the key activates it — no engine toggle needed.",
		docsUrl: "https://app.tavily.com/",
	},
	{
		id: "BRAVE_API_KEY",
		label: "Brave Search",
		description:
			"Web-search engine for the researcher sub-agent — the alternative to Tavily. Setting the key activates it.",
		docsUrl: "https://brave.com/search/api/",
	},
	{
		id: "CLOUDFLARE_API_TOKEN",
		label: "Cloudflare R2",
		description:
			"Backs up the data folder to a private R2 bucket in your own Cloudflare account (Settings → Backup), instead of signing in with wrangler. The link opens Cloudflare's token page with the R2 permissions filled in; a token (not a Global API Key) with R2 read and write access to one account is enough: Lanna lists that account's buckets, creates `lanna` when it is missing, and uploads or brings back files.",
		docsUrl: CLOUDFLARE_TOKEN_URL,
	},
] as const;

const AUTH_KEY_IDS: ReadonlySet<string> = new Set(AUTH_KEYS.map((k) => k.id));

export function isKnownAuthKey(id: string): boolean {
	return AUTH_KEY_IDS.has(id);
}

export function isPlainAuthSetting(id: string): boolean {
	return AUTH_KEYS.some((k) => k.id === id && k.plain === true);
}

interface AuthProviderInfo {
	id: string;
	envVar: string;
	label: string;
}

export const AUTH_PROVIDER_KEYS: readonly AuthProviderInfo[] = [
	{ id: "ant-ling", envVar: "ANT_LING_API_KEY", label: "Ant Ling" },
	{ id: "anthropic", envVar: "ANTHROPIC_API_KEY", label: "Anthropic" },
	{ id: "baseten", envVar: "BASETEN_API_KEY", label: "Baseten" },
	{ id: "cerebras", envVar: "CEREBRAS_API_KEY", label: "Cerebras" },
	{ id: "deepseek", envVar: "DEEPSEEK_API_KEY", label: "DeepSeek" },
	{ id: "fireworks", envVar: "FIREWORKS_API_KEY", label: "Fireworks" },
	{ id: "google", envVar: "GEMINI_API_KEY", label: "Google" },
	{ id: "groq", envVar: "GROQ_API_KEY", label: "Groq" },
	{ id: "huggingface", envVar: "HF_TOKEN", label: "Hugging Face" },
	{ id: "kimi-coding", envVar: "KIMI_API_KEY", label: "Kimi For Coding" },
	{ id: "meta", envVar: "META_API_KEY", label: "Meta" },
	{ id: "minimax", envVar: "MINIMAX_API_KEY", label: "MiniMax" },
	{ id: "minimax-cn", envVar: "MINIMAX_CN_API_KEY", label: "MiniMax CN" },
	{ id: "mistral", envVar: "MISTRAL_API_KEY", label: "Mistral" },
	{ id: "moonshotai", envVar: "MOONSHOT_API_KEY", label: "Moonshot AI" },
	{ id: "moonshotai-cn", envVar: "MOONSHOT_API_KEY", label: "Moonshot AI CN" },
	{ id: "nvidia", envVar: "NVIDIA_API_KEY", label: "NVIDIA" },
	{ id: "openai", envVar: "OPENAI_API_KEY", label: "OpenAI" },
	{ id: "opencode", envVar: "OPENCODE_API_KEY", label: "OpenCode Zen" },
	{ id: "opencode-go", envVar: "OPENCODE_API_KEY", label: "OpenCode Go" },
	{ id: "openrouter", envVar: "OPENROUTER_API_KEY", label: "OpenRouter" },
	{ id: "qwen-token-plan", envVar: "QWEN_TOKEN_PLAN_API_KEY", label: "Qwen Token Plan" },
	{ id: "qwen-token-plan-cn", envVar: "QWEN_TOKEN_PLAN_CN_API_KEY", label: "Qwen Token Plan CN" },
	{ id: "qwen-token-plan-individual", envVar: "QWEN_TOKEN_PLAN_API_KEY", label: "Qwen Token Plan Individual" },
	{ id: "radius", envVar: "RADIUS_API_KEY", label: "Radius" },
	{ id: "together", envVar: "TOGETHER_API_KEY", label: "Together" },
	{ id: "typesafe", envVar: "TYPESAFE_API_KEY", label: "TypeSafe" },
	{ id: "vercel-ai-gateway", envVar: "AI_GATEWAY_API_KEY", label: "Vercel AI Gateway" },
	{ id: "xai", envVar: "XAI_API_KEY", label: "xAI" },
	{ id: "xiaomi", envVar: "XIAOMI_API_KEY", label: "Xiaomi" },
	{ id: "xiaomi-token-plan-ams", envVar: "XIAOMI_TOKEN_PLAN_AMS_API_KEY", label: "Xiaomi Token Plan AMS" },
	{ id: "xiaomi-token-plan-cn", envVar: "XIAOMI_TOKEN_PLAN_CN_API_KEY", label: "Xiaomi Token Plan CN" },
	{ id: "xiaomi-token-plan-sgp", envVar: "XIAOMI_TOKEN_PLAN_SGP_API_KEY", label: "Xiaomi Token Plan SGP" },
	{ id: "zai", envVar: "ZAI_API_KEY", label: "Z.AI" },
	{ id: "zai-coding-cn", envVar: "ZAI_CODING_CN_API_KEY", label: "Z.AI Coding CN" },
] as const;

export const AUTH_PROVIDER_ENV_VARS: ReadonlySet<string> = new Set(AUTH_PROVIDER_KEYS.map((p) => p.envVar));

export function isProviderEnvVar(envVar: string): boolean {
	return AUTH_PROVIDER_ENV_VARS.has(envVar);
}

type KeyShapeResult = { ok: true } | { ok: false; error: string };

export function validateKeyShape(id: string, rawValue: string): KeyShapeResult {
	const value = rawValue.trim();
	const nonEmpty = (min: number) =>
		value.length >= min && !/\s/.test(value)
			? { ok: true as const }
			: {
					ok: false as const,
					error: `That doesn't look like a whole key: it needs at least ${min} characters and no spaces.`,
				};
	switch (id) {
		case "TAVILY_API_KEY":
			return value.startsWith("tvly-")
				? nonEmpty(20)
				: { ok: false, error: 'A Tavily key starts with "tvly-". Copy it again from Tavily.' };
		case "CONTEXT_API_KEY":
		case "BRAVE_API_KEY":
			// No public key format: a length floor catches truncated pastes.
			return nonEmpty(20);
		case "ELEVENLABS_API_KEY":
			// "sk_" + hex today; older keys were bare hex — length floor only.
			return nonEmpty(20);
		case "DEEPGRAM_API_KEY":
			// No public key format: a length floor catches truncated pastes.
			return nonEmpty(20);
		case "PHONIC_API_KEY":
			return nonEmpty(20);
		case "AZURE_SPEECH_KEY":
			// 32 hex characters today; a length floor only.
			return nonEmpty(20);
		case "DEEPL_API_KEY":
			// A UUID, plus ":fx" on Free keys.
			return nonEmpty(30);
		case "CLOUDFLARE_API_TOKEN":
			// 40 characters today; a length floor only.
			return nonEmpty(20);
		case "AZURE_SPEECH_REGION":
			return /^[a-z0-9]{4,40}$/.test(value)
				? { ok: true }
				: { ok: false, error: "Use a region name such as westeurope: lowercase letters and digits only." };
		default:
			return { ok: false, error: `unknown key "${id}" (supported: ${[...AUTH_KEY_IDS].join(", ")})` };
	}
}

export function genericProviderKeyGuard(id: string, rawValue: string): KeyShapeResult {
	const value = rawValue.trim();
	if (value.length >= 12 && !/\s/.test(value)) return { ok: true };
	return { ok: false, error: "That doesn't look like a whole key: it needs at least 12 characters and no spaces." };
}

export function maskKey(value: string): string {
	const v = value.trim();
	if (v.length <= 4) return `…${v}`;
	return `…${v.slice(-4)}`;
}

export interface AuthKeyStatus {
	id: string;
	info: AuthKeyInfo | null;
	present: boolean;
	masked: string | null;
	source: "env" | "file" | "none";
	shadowedByEnv: boolean;
	savedAt?: string | null;
	disabled?: boolean;
	value?: string;
}
