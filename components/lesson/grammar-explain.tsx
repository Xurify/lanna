"use client";

import { isAllowedReferenceUrl, type LessonExplain } from "@/src/core";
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

export function GrammarExplain({ explain }: { explain: LessonExplain }) {
	const link = isAllowedReferenceUrl(explain.wiki) ? explain.wiki : null;
	return (
		<div
			className="flex flex-col gap-4 font-prose text-[15px] leading-relaxed"
			data-testid="grammar-explain"
			data-checked={explain.checked ?? "unchecked"}
		>
			<Contrast c={explain.contrast} />
			{link && (
				<a
					href={link}
					target="_blank"
					rel="noopener noreferrer"
					className="font-ui text-[13px] font-[550] text-ink-3 underline decoration-[var(--q-line-2)] underline-offset-[3px] hover:text-ink-2"
				>
					The grammar page on slovak.wiki
				</a>
			)}
		</div>
	);
}
