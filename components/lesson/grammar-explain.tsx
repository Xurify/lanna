"use client";

import { isAllowedReferenceUrl, type AspectSide, type AspectSketch, type LessonExplain } from "@/src/core";
import { cn } from "@/lib/utils";
import { useActiveLanguage } from "@/components/speech";

function Highlight({ sk, form }: { sk: string; form: string }) {
	const at = sk.indexOf(form);
	if (at < 0) return <>{sk}</>;
	return (
		<>
			{sk.slice(0, at)}
			<b className="font-semibold text-teal-2">{form}</b>
			{sk.slice(at + form.length)}
		</>
	);
}

function Contrast({ c }: { c: LessonExplain["contrast"] }) {
	const lang = useActiveLanguage();
	return (
		<div className="flex flex-col gap-2" data-testid="explain-contrast">
			{[c.first, c.second].map((line) => (
				<div key={line.sk}>
					<p className="text-foreground" lang={lang?.code}>
						<Highlight sk={line.sk} form={line.form} />
					</p>
					<p className="text-muted-foreground" data-no-word-lookup="true">
						{line.en}
					</p>
				</div>
			))}
		</div>
	);
}

function WikiLink({ explain }: { explain: LessonExplain }) {
	const link = isAllowedReferenceUrl(explain.wiki) ? explain.wiki : null;
	if (!link) return null;
	return (
		<a
			href={link}
			target="_blank"
			rel="noopener noreferrer"
			className="self-start font-ui text-sm font-[550] text-ink-3 underline decoration-[var(--q-line-2)] underline-offset-3 hover:text-ink-2"
		>
			The grammar page on slovak.wiki
		</a>
	);
}

export function GrammarExplain({ explain }: { explain: LessonExplain }) {
	return (
		<div
			className="flex flex-col gap-4 font-prose text-[15px] leading-relaxed"
			data-testid="grammar-explain"
			data-checked={explain.checked ?? "unchecked"}
		>
			<Contrast c={explain.contrast} />
			<WikiLink explain={explain} />
		</div>
	);
}

type ContrastLine = LessonExplain["contrast"]["first"];

const stem = (lemma: string) => lemma.toLowerCase().replace(/ť$/u, "");
const lineFor = (side: AspectSide, explain?: LessonExplain): ContrastLine | undefined =>
	[explain?.contrast.first, explain?.contrast.second].find((l) => l?.form.toLowerCase().startsWith(stem(side.lemma))) ??
	side.example;

function Stroke({ finished }: { finished: boolean }) {
	return (
		<svg
			viewBox="0 0 96 12"
			className={cn("h-3 w-full max-w-24", finished ? "text-teal-2" : "text-ink-3")}
			preserveAspectRatio="xMinYMid meet"
			aria-hidden="true"
			focusable="false"
		>
			{finished ? (
				<>
					<line x1="2" y1="6" x2="58" y2="6" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
					<circle cx="60" cy="6" r="5" fill="currentColor" />
				</>
			) : (
				<>
					<line x1="2" y1="6" x2="90" y2="6" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
					<path
						d="M 85 1.5 L 92 6 L 85 10.5"
						fill="none"
						stroke="currentColor"
						strokeWidth="2.5"
						strokeLinejoin="round"
						strokeLinecap="round"
					/>
				</>
			)}
		</svg>
	);
}

const ROW_LABEL = "font-ui text-xs text-ink-3";

function Head({ side, finished }: { side: AspectSide; finished: boolean }) {
	const lang = useActiveLanguage();
	return (
		<div
			className="mb-1 flex min-w-0 flex-col gap-1"
			data-testid={finished ? "aspect-perfective" : "aspect-imperfective"}
		>
			<span className={cn("font-semibold", finished ? "text-teal-2" : "text-foreground")} lang={lang?.code}>
				{side.lemma}
			</span>
			<Stroke finished={finished} />
			<span className="font-ui text-sm leading-snug text-ink-3">
				{finished ? "done once, as a whole" : "goes on, or repeats"}
			</span>
		</div>
	);
}

function Example({ line }: { line?: ContrastLine }) {
	const lang = useActiveLanguage();
	if (!line) return <span />;
	return (
		<p className="mt-1 leading-snug">
			<span className="text-foreground" lang={lang?.code}>
				<Highlight sk={line.sk} form={line.form} />
			</span>{" "}
			<span className="text-muted-foreground" data-no-word-lookup="true">
				{line.en}
			</span>
		</p>
	);
}

function FormRow({ label, imperfective, perfective }: { label: string; imperfective?: string; perfective?: string }) {
	const lang = useActiveLanguage();
	if (!imperfective && !perfective) return null;
	return (
		<>
			<span className={ROW_LABEL}>{label}</span>
			<span lang={lang?.code}>{imperfective ?? "–"}</span>
			<span lang={lang?.code}>{perfective ?? "–"}</span>
		</>
	);
}

export function AspectExplain({ sketch, explain }: { sketch: AspectSketch; explain?: LessonExplain }) {
	const { imperfective, perfective } = sketch;
	const lines = [lineFor(imperfective, explain), lineFor(perfective, explain)];
	return (
		<figure className="flex flex-col gap-3 font-prose text-[15px] leading-relaxed" data-testid="aspect-sketch">
			<div className="grid grid-cols-[3.25rem_1fr_1fr] items-baseline gap-x-4 gap-y-1 sm:grid-cols-[4rem_14rem_14rem]">
				<span aria-hidden="true" />
				<Head side={imperfective} finished={false} />
				<Head side={perfective} finished />
				<FormRow label="past" imperfective={imperfective.past} perfective={perfective.past} />
				<FormRow label="future" imperfective={imperfective.future} perfective={perfective.future} />
				{lines.some(Boolean) && (
					<>
						<span className={cn(ROW_LABEL, "mt-1")}>e.g.</span>
						<Example line={lines[0]} />
						<Example line={lines[1]} />
					</>
				)}
			</div>
			<figcaption className="font-ui text-sm text-ink-3">
				English often uses one verb for both. Ask: is it done once, as a whole?
			</figcaption>
			{explain && <WikiLink explain={explain} />}
		</figure>
	);
}
