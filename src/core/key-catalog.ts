export interface ServiceKey {
	id: string;
	label: string;
	description: string;
	docsUrl: string;
	shortest?: number;
	shape?: { pattern: RegExp; problem: string };
	notSecret?: true;
}

export interface ProviderKey {
	id: string;
	label: string;
	envVar: string;
}

export interface KeyStatus {
	id: string;
	info: ServiceKey | null;
	present: boolean;
	masked: string | null;
	source: "env" | "file" | "none";
	shadowedByEnv: boolean;
	disabled: boolean;
	savedAt: string | null;
	value?: string;
}

// Cloudflare fills its token page in from this address and drops a permission it does not know:
// developers.cloudflare.com/fundamentals/api/how-to/account-owned-token-template
const CLOUDFLARE_TOKEN_PAGE = new URL("https://dash.cloudflare.com/profile/api-tokens");
CLOUDFLARE_TOKEN_PAGE.search = new URLSearchParams({
	permissionGroupKeys: JSON.stringify([
		{ key: "workers_r2", type: "edit" },
		{ key: "account_settings", type: "read" },
	]),
	accountId: "*",
	zoneId: "all",
	name: "Lanna backup",
}).toString();

export const SERVICE_KEYS: readonly ServiceKey[] = [
	{
		id: "ELEVENLABS_API_KEY",
		label: "ElevenLabs",
		description: "The best voices for the language you are learning. Without it Lanna uses free Edge voices.",
		docsUrl: "https://elevenlabs.io/app/settings/api-keys",
	},
	{
		id: "DEEPGRAM_API_KEY",
		label: "Deepgram",
		description: "Turns what you say into text while you dictate. The key needs at least the Member role.",
		docsUrl: "https://console.deepgram.com/",
	},
	{
		id: "AZURE_SPEECH_KEY",
		label: "Azure Speech",
		description:
			"Scores every sound of a line you say in Speak and Speed, in most European languages. It needs the region below too. Without it, clarity is judged from the words speech-to-text could make out.",
		docsUrl: "https://portal.azure.com/#create/Microsoft.CognitiveServicesSpeechServices",
	},
	{
		id: "AZURE_SPEECH_REGION",
		label: "Azure Speech region",
		description: "Where your Azure Speech resource lives, such as westeurope or germanywestcentral.",
		docsUrl: "https://learn.microsoft.com/azure/ai-services/speech-service/regions",
		shape: {
			pattern: /^[a-z0-9]{4,40}$/,
			problem: "Use a region name such as westeurope: lowercase letters and digits only.",
		},
		notSecret: true,
	},
	{
		id: "PHONIC_API_KEY",
		label: "Phonic",
		description:
			"Live talk, where you and the tutor can interrupt each other. An OpenAI key works as well. During a call your microphone goes to that service; the transcript and the report stay on this computer. Rehearse and the turn-by-turn scene need neither key.",
		docsUrl: "https://phonic.ai/",
	},
	{
		id: "DEEPL_API_KEY",
		label: "DeepL",
		description:
			"Translates the words and phrases you look up in Hybrid and Translator modes, ahead of Google Translate. A Free key (ending in :fx) covers 500,000 characters a month.",
		docsUrl: "https://www.deepl.com/your-account/keys",
		shortest: 30,
	},
	{
		id: "CONTEXT_API_KEY",
		label: "Context",
		description: "Lets the tutor search the web. One search key is enough; Context is used first.",
		docsUrl: "https://context.dev/signup",
	},
	{
		id: "TAVILY_API_KEY",
		label: "Tavily",
		description: "Lets the tutor search the web. Used when there is no Context key.",
		docsUrl: "https://app.tavily.com/",
		shape: { pattern: /^tvly-/, problem: 'A Tavily key starts with "tvly-". Copy it again from Tavily.' },
	},
	{
		id: "BRAVE_API_KEY",
		label: "Brave Search",
		description: "Lets the tutor search the web. Used when there is no Context or Tavily key.",
		docsUrl: "https://brave.com/search/api/",
	},
	{
		id: "CLOUDFLARE_API_TOKEN",
		label: "Cloudflare R2",
		description:
			"Backs up your data to a private bucket in your own Cloudflare account (Settings → Backup), without signing in through wrangler. The link opens Cloudflare's token page with the right permissions filled in. Use a token for one account, not a Global API Key; Lanna creates the `lanna` bucket when it is missing.",
		docsUrl: CLOUDFLARE_TOKEN_PAGE.href,
	},
];

const PROVIDERS: Readonly<Record<string, readonly [label: string, envVar: string]>> = {
	"ant-ling": ["Ant Ling", "ANT_LING_API_KEY"],
	anthropic: ["Anthropic", "ANTHROPIC_API_KEY"],
	baseten: ["Baseten", "BASETEN_API_KEY"],
	cerebras: ["Cerebras", "CEREBRAS_API_KEY"],
	deepseek: ["DeepSeek", "DEEPSEEK_API_KEY"],
	fireworks: ["Fireworks", "FIREWORKS_API_KEY"],
	google: ["Google", "GEMINI_API_KEY"],
	groq: ["Groq", "GROQ_API_KEY"],
	huggingface: ["Hugging Face", "HF_TOKEN"],
	"kimi-coding": ["Kimi For Coding", "KIMI_API_KEY"],
	meta: ["Meta", "META_API_KEY"],
	minimax: ["MiniMax", "MINIMAX_API_KEY"],
	"minimax-cn": ["MiniMax CN", "MINIMAX_CN_API_KEY"],
	mistral: ["Mistral", "MISTRAL_API_KEY"],
	moonshotai: ["Moonshot AI", "MOONSHOT_API_KEY"],
	"moonshotai-cn": ["Moonshot AI CN", "MOONSHOT_API_KEY"],
	nvidia: ["NVIDIA", "NVIDIA_API_KEY"],
	openai: ["OpenAI", "OPENAI_API_KEY"],
	opencode: ["OpenCode Zen", "OPENCODE_API_KEY"],
	"opencode-go": ["OpenCode Go", "OPENCODE_API_KEY"],
	openrouter: ["OpenRouter", "OPENROUTER_API_KEY"],
	"qwen-token-plan": ["Qwen Token Plan", "QWEN_TOKEN_PLAN_API_KEY"],
	"qwen-token-plan-cn": ["Qwen Token Plan CN", "QWEN_TOKEN_PLAN_CN_API_KEY"],
	"qwen-token-plan-individual": ["Qwen Token Plan Individual", "QWEN_TOKEN_PLAN_API_KEY"],
	radius: ["Radius", "RADIUS_API_KEY"],
	together: ["Together", "TOGETHER_API_KEY"],
	typesafe: ["TypeSafe", "TYPESAFE_API_KEY"],
	"vercel-ai-gateway": ["Vercel AI Gateway", "AI_GATEWAY_API_KEY"],
	xai: ["xAI", "XAI_API_KEY"],
	xiaomi: ["Xiaomi", "XIAOMI_API_KEY"],
	"xiaomi-token-plan-ams": ["Xiaomi Token Plan AMS", "XIAOMI_TOKEN_PLAN_AMS_API_KEY"],
	"xiaomi-token-plan-cn": ["Xiaomi Token Plan CN", "XIAOMI_TOKEN_PLAN_CN_API_KEY"],
	"xiaomi-token-plan-sgp": ["Xiaomi Token Plan SGP", "XIAOMI_TOKEN_PLAN_SGP_API_KEY"],
	zai: ["Z.AI", "ZAI_API_KEY"],
	"zai-coding-cn": ["Z.AI Coding CN", "ZAI_CODING_CN_API_KEY"],
};

export const PROVIDER_KEYS: readonly ProviderKey[] = Object.entries(PROVIDERS).map(([id, [label, envVar]]) => ({
	id,
	label,
	envVar,
}));

const PROVIDER_VARIABLES: ReadonlySet<string> = new Set(PROVIDER_KEYS.map(({ envVar }) => envVar));

const SHORTEST_SERVICE_KEY = 20;
const SHORTEST_PROVIDER_KEY = 12;

export function serviceKey(id: string): ServiceKey | undefined {
	return SERVICE_KEYS.find((service) => service.id === id);
}

export function isProviderVariable(id: string): boolean {
	return PROVIDER_VARIABLES.has(id);
}

export function isSaveableKey(id: string): boolean {
	return isProviderVariable(id) || serviceKey(id) !== undefined;
}

export function keyProblem(id: string, value: string): string | null {
	const key = value.trim();
	const service = serviceKey(id);
	if (service?.shape && !service.shape.pattern.test(key)) return service.shape.problem;
	if (service?.notSecret) return null;
	const shortest = service ? (service.shortest ?? SHORTEST_SERVICE_KEY) : SHORTEST_PROVIDER_KEY;
	return key.length < shortest || /\s/.test(key)
		? `That doesn't look like a whole key: it needs at least ${shortest} characters and no spaces.`
		: null;
}
