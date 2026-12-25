"use client";

import { useActiveLanguage } from "@/components/speech";
import type { ArcStepState } from "@/src/core";

export function StepName({ step, short = false }: { step: ArcStepState; short?: boolean }) {
	const language = useActiveLanguage();
	const own = language ? step.names[language.id] : undefined;
	if (!own) return <>{step.english}</>;
	return (
		<>
			<span lang={language!.code}>{own}</span>
			{!short && ` (${step.english.toLowerCase()})`}
		</>
	);
}
