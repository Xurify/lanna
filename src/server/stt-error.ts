import { redactSecrets } from "./keys.ts";

const OUT_OF_CREDIT = /quota|credit|billing|insufficient|payment|subscription/i;
const DETAIL_CHARS = 90;
const KEYS = "Settings → API keys";
const ENGINE = "Settings → Sound";

export type SttService = "ElevenLabs" | "Groq" | "Deepgram";

interface SttFailureBody {
	message?: string;
	code?: string;
}

// ElevenLabs answers {"detail":{"code","message"}}, Groq {"error":{"code","message"}}, Deepgram {"err_code","err_msg"}.
function readBody(raw: string): SttFailureBody {
	let body: unknown;
	try {
		body = JSON.parse(raw);
	} catch {
		return raw.trim() ? { message: raw.trim() } : {};
	}
	if (!body || typeof body !== "object") return {};
	const record = body as Record<string, unknown>;
	const inner = [record.detail, record.error].find((v) => v && typeof v === "object") as
		| Record<string, unknown>
		| undefined;
	const pick = (...values: unknown[]) => values.find((v): v is string => typeof v === "string" && v.trim() !== "");
	const message = pick(inner?.message, record.err_msg, record.message, record.detail, record.error);
	const code = pick(inner?.code, inner?.status, inner?.type, record.err_code);
	return { ...(message ? { message: message.trim() } : {}), ...(code ? { code } : {}) };
}

function clip(text: string): string {
	return text.length > DETAIL_CHARS ? `${text.slice(0, DETAIL_CHARS - 3).trimEnd()}...` : text;
}

export function describeSttFailure(service: SttService, status: number, rawBody: string): string {
	const { message, code } = readBody(redactSecrets(rawBody));
	const detail = `(${[status, code].filter(Boolean).join(" ")}${message ? `: ${clip(message.replace(/\.$/, ""))}` : ""})`;
	let what: string;
	if (status === 402 || (message && OUT_OF_CREDIT.test(message)))
		what = `The ${service} key is out of credit, so your speech was not transcribed. Add credit with ${service}, or switch engine in ${ENGINE}.`;
	else if (status === 401)
		what = `${service} did not accept the API key, so your speech was not transcribed. Enter a working ${service} key in ${KEYS}, or switch engine in ${ENGINE}.`;
	else if (status === 403)
		what = `${service} refused speech-to-text for this API key. Check the key's permissions with ${service}, or switch engine in ${ENGINE}.`;
	else if (status === 429) what = `${service} is limiting speech-to-text requests right now. Try again in a minute.`;
	else if (status >= 500)
		what = `${service} had a problem on its side transcribing your speech. Try again in a few minutes, or switch engine in ${ENGINE}.`;
	else what = `${service} could not transcribe this recording.`;
	return `${what} ${detail}`;
}
