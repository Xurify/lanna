"use client";

interface WhyReuse {
	sentence: string;
	answer: string;
	lemma: string;
	given: string;
	translation?: string;
	focus?: string;
}

export async function startTutorChat(
	router: { push: (href: string) => void },
	opts: {
		title: string;
		prompt: string;
		activity?: "tutor";
		unit?: string;
		reuse?: WhyReuse;
	},
): Promise<void> {
	const tutorUnit = opts.activity === "tutor" && !opts.reuse ? opts.unit : undefined;
	if (opts.reuse) {
		const res = await fetch("/api/why", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ title: opts.title, ...opts.reuse }),
		});
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const { id, reused } = (await res.json()) as { id: string; reused: boolean };
		router.push(reused ? `/chat/${id}` : `/chat/${id}?prompt=${encodeURIComponent(opts.prompt)}`);
		return;
	}
	const res = await fetch("/api/chats", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ title: opts.title, kind: "chat", ...(tutorUnit ? { tutorUnit } : {}) }),
	});
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	const { id } = (await res.json()) as { id: string };
	router.push(`/chat/${id}?prompt=${encodeURIComponent(opts.prompt)}`);
}

export function whyPrompt(item: { sentence: string; answer: string; given: string; lemma: string }): string {
	return `Why? In "${item.sentence}" it is "${item.answer}", and I wrote "${item.given || "nothing"}".`;
}

export function sentencePrompt(card: { sentence: string; answer: string; given: string }): string {
	const given = card.given.trim();
	const miss = given && given !== card.answer ? ` I wrote "${given}" instead of "${card.answer}".` : "";
	return `What does each part of "${card.sentence}" mean?${miss}`;
}

export function partPrompt(part: string, sentence: string): string {
	const where = sentence && sentence !== part ? ` in "${sentence}"` : "";
	return `What does "${part}" mean${where}, and why this form?`;
}

const settleBeforeAsking = new Set<() => Promise<void>>();

export function onAskLeaving(settle: () => Promise<void>): () => void {
	settleBeforeAsking.add(settle);
	return () => settleBeforeAsking.delete(settle);
}

export async function askAbout(
	router: { push: (href: string) => void },
	ask:
		| { kind: "sentence"; sentence: string; translation: string; answer: string; lemma: string; given: string }
		| { kind: "part"; part: string; sentence: string; translation?: string },
): Promise<void> {
	await Promise.all([...settleBeforeAsking].map((settle) => settle()));
	if (ask.kind === "sentence") {
		return startTutorChat(router, {
			title: `Explain "${ask.sentence}"`,
			prompt: sentencePrompt(ask),
			reuse: {
				sentence: ask.sentence,
				answer: ask.sentence,
				lemma: ask.lemma,
				given: ask.given,
				translation: ask.translation,
				focus: ask.answer,
			},
		});
	}
	const sentence = ask.sentence || ask.part;
	return startTutorChat(router, {
		title: `Explain "${ask.part}"`,
		prompt: partPrompt(ask.part, ask.sentence),
		reuse: { sentence, answer: ask.part, lemma: "", given: "", translation: ask.translation },
	});
}
