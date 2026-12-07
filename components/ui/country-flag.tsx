import React, { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Maps a language identifier, profile id, or BCP-47 tag to an ISO 3166-1 alpha-2 country code.
 */
export function langToCountryCode(lang?: string): string {
	if (!lang) return "UN";
	const l = lang.toLowerCase().trim();
	switch (l) {
		case "slovak":
		case "sk":
		case "sk-sk":
			return "SK";
		case "russian":
		case "ru":
		case "ru-ru":
			return "RU";
		case "english":
		case "en":
		case "en-us":
		case "en-gb":
			return "GB";
		case "german":
		case "de":
		case "de-de":
			return "DE";
		case "french":
		case "fr":
		case "fr-fr":
			return "FR";
		case "spanish":
		case "es":
		case "es-es":
			return "ES";
		case "italian":
		case "it":
		case "it-it":
			return "IT";
		case "portuguese":
		case "pt":
		case "pt-pt":
		case "pt-br":
			return "PT";
		case "czech":
		case "cs":
		case "cz":
			return "CZ";
		case "polish":
		case "pl":
			return "PL";
		case "ukrainian":
		case "uk":
		case "ua":
			return "UA";
		case "estonian":
		case "et":
		case "ee":
			return "EE";
		case "finnish":
		case "fi":
			return "FI";
		case "swedish":
		case "sv":
		case "se":
			return "SE";
		case "dutch":
		case "nl":
			return "NL";
		case "hungarian":
		case "hu":
			return "HU";
		case "slovene":
		case "sl":
		case "si":
			return "SI";
		case "croatian":
		case "hr":
			return "HR";
		case "bulgarian":
		case "bg":
			return "BG";
		case "latvian":
		case "lv":
			return "LV";
		case "lithuanian":
		case "lt":
			return "LT";
		case "romanian":
		case "ro":
			return "RO";
		case "greek":
		case "el":
		case "gr":
			return "GR";
		case "turkish":
		case "tr":
			return "TR";
		case "norwegian":
		case "no":
			return "NO";
		case "danish":
		case "da":
		case "dk":
			return "DK";
		case "icelandic":
		case "is":
			return "IS";
		case "irish":
		case "ga":
		case "ie":
			return "IE";
		case "welsh":
		case "cy":
			return "GB";
		case "basque":
		case "eu":
			return "ES";
		case "catalan":
		case "ca":
			return "ES";
		case "galician":
		case "gl":
			return "ES";
		case "serbian":
		case "sr":
		case "rs":
			return "RS";
		case "macedonian":
		case "mk":
			return "MK";
		case "belarusian":
		case "be":
		case "by":
			return "BY";
		case "albanian":
		case "sq":
		case "al":
			return "AL";
		case "maltese":
		case "mt":
			return "MT";
		case "arabic":
		case "ar":
		case "sa":
			return "SA";
		case "hebrew":
		case "he":
		case "il":
			return "IL";
		case "persian":
		case "fa":
		case "ir":
			return "IR";
		case "hindi":
		case "hi":
		case "in":
			return "IN";
		case "urdu":
		case "ur":
		case "pk":
			return "PK";
		case "bengali":
		case "bn":
		case "bd":
			return "BD";
		case "punjabi":
		case "pa":
			return "IN";
		case "tamil":
		case "ta":
			return "IN";
		case "telugu":
		case "te":
			return "IN";
		case "malayalam":
		case "ml":
			return "IN";
		case "japanese":
		case "ja":
		case "jp":
			return "JP";
		case "korean":
		case "ko":
		case "kr":
			return "KR";
		case "chinese":
		case "zh":
		case "cn":
			return "CN";
		case "vietnamese":
		case "vi":
		case "vn":
			return "VN";
		case "thai":
		case "th":
			return "TH";
		case "indonesian":
		case "id":
			return "ID";
		case "malay":
		case "ms":
		case "my":
			return "MY";
		case "filipino":
		case "tl":
		case "ph":
			return "PH";
		case "swahili":
		case "sw":
		case "ke":
			return "KE";
		case "amharic":
		case "am":
			return "ET";
		case "georgian":
		case "ka":
		case "ge":
			return "GE";
		case "armenian":
		case "hy":
			return "AM";
		case "azerbaijani":
		case "az":
			return "AZ";
		case "kazakh":
		case "kk":
		case "kz":
			return "KZ";
		case "uzbek":
		case "uz":
			return "UZ";
		case "mongolian":
		case "mn":
			return "MN";
		default:
			return l.length === 2 ? l.toUpperCase() : "UN";
	}
}

interface CountryFlagProps {
	/** Language ID (e.g. "slovak", "russian", "sk", "ru", "en"). */
	lang?: string;
	/** Direct 2-letter country code (e.g. "SK", "RU", "GB"). Takes precedence over `lang`. */
	code?: string;
	/** Optional class string for sizing and layout. */
	className?: string;
	/** Title/tooltip for accessibility. */
	title?: string;
}

type FlagProps = { className?: string; title?: string; preserveAspectRatio?: string };
type FlagComponent = React.ComponentType<FlagProps>;

function FlagSK({ className, preserveAspectRatio }: FlagProps) {
	return (
		<svg
			viewBox="0 85.333 512 341.333"
			className={className}
			preserveAspectRatio={preserveAspectRatio}
			aria-hidden="true"
		>
			<path fill="#FFF" d="M0 85.337h512v341.326H0z" />
			<path fill="#0052B4" d="M0 196.641h512v118.717H0z" />
			<path fill="#D80027" d="M0 315.359h512v111.304H0z" />
			<path
				fill="#FFF"
				d="M129.468 181.799v85.136c0 48.429 63.267 63.267 63.267 63.267S256 315.362 256 266.935v-85.136H129.468z"
			/>
			<path
				fill="#D80027"
				d="M146.126 184.294v81.941c0 5.472 1.215 10.64 3.623 15.485h85.97c2.408-4.844 3.623-10.012 3.623-15.485v-81.941h-93.216z"
			/>
			<path
				fill="#FFF"
				d="M221.301 241.427h-21.425v-14.283h14.284v-14.283h-14.284v-14.284h-14.283v14.284h-14.282v14.283h14.282v14.283h-21.426v14.284h21.426v14.283h14.283v-14.283h21.425z"
			/>
			<path
				fill="#0052B4"
				d="M169.232 301.658c9.204 5.783 18.66 9.143 23.502 10.636 4.842-1.494 14.298-4.852 23.502-10.636 9.282-5.833 15.79-12.506 19.484-19.939a24.878 24.878 0 0 0-14.418-4.583c-1.956 0-3.856.232-5.682.657-3.871-8.796-12.658-14.94-22.884-14.94-10.227 0-19.013 6.144-22.884 14.94a25.048 25.048 0 0 0-5.682-.657 24.88 24.88 0 0 0-14.418 4.583c3.691 7.433 10.198 14.106 19.48 19.939z"
			/>
		</svg>
	);
}

function FlagRU({ className, preserveAspectRatio }: FlagProps) {
	return (
		<svg viewBox="0 0 513 342" className={className} preserveAspectRatio={preserveAspectRatio} aria-hidden="true">
			<path fill="#FFF" d="M0 0h513v114H0z" />
			<path fill="#0039a6" d="M0 114h513v114H0z" />
			<path fill="#d52b1e" d="M0 228h513v114H0z" />
		</svg>
	);
}

function FlagEE({ className, preserveAspectRatio }: FlagProps) {
	return (
		<svg viewBox="0 0 513 342" className={className} preserveAspectRatio={preserveAspectRatio} aria-hidden="true">
			<path fill="#111" d="M0 0h513v342H0z" />
			<path fill="#368FD8" d="M0 0h513v114H0z" />
			<path fill="#FFF" d="M0 228h513v114H0z" />
		</svg>
	);
}

const BUILTIN_FLAGS: Record<string, FlagComponent> = {
	SK: FlagSK,
	RU: FlagRU,
	EE: FlagEE,
};

let flags: Record<string, FlagComponent> | null = null;
let loading: Promise<void> | null = null;

export function loadFlags(): Promise<void> {
	loading ??= import("country-flag-icons/react/3x2").then((module) => {
		flags = module as unknown as Record<string, FlagComponent>;
	});
	return loading;
}

export function CountryFlag({ lang, code, className, title }: CountryFlagProps) {
	const countryCode = (code ?? langToCountryCode(lang)).toUpperCase();
	const builtin = BUILTIN_FLAGS[countryCode];
	const [ready, setReady] = useState(Boolean(builtin) || flags !== null);
	useEffect(() => {
		if (!builtin && !flags) void loadFlags().then(() => setReady(true));
	}, [builtin]);
	const Flag = builtin ?? (ready ? flags?.[countryCode] : undefined);

	return (
		<span
			role="img"
			aria-label={title ?? `${countryCode} flag`}
			title={title ?? `${countryCode} flag`}
			data-country-code={countryCode}
			className={cn(
				"relative inline-flex items-center justify-center shrink-0 overflow-hidden rounded-[3px] select-none bg-well w-6 h-4",
				className,
			)}
		>
			{Flag ? (
				<Flag className="block h-full w-full" preserveAspectRatio="xMidYMid slice" />
			) : ready ? (
				<span className="text-[9px] font-bold uppercase tracking-tight text-muted-foreground select-none">
					{countryCode}
				</span>
			) : null}
			<span
				aria-hidden="true"
				className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-[rgb(var(--q-shadow-rgb)/0.14)] dark:ring-white/[0.12]"
			/>
		</span>
	);
}
