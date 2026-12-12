export async function saveSpeakPractice(href: string) {
	const url = new URL(window.location.href);
	const targetId = url.searchParams.get("ladder");
	const day = Number(url.searchParams.get("step"));
	if (!targetId || !day) return;
	url.searchParams.delete("ladder");
	url.searchParams.delete("step");
	if (url.pathname + url.search !== href) return;
	try {
		const response = await fetch("/api/target-ladder", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				action: "practice",
				practice: href,
				kind: "speak",
				targetId,
				day,
				tz: new Date().getTimezoneOffset(),
			}),
			keepalive: true,
		});
		if (response.ok) window.dispatchEvent(new Event("ladder-progress"));
	} catch {
		console.warn("Could not save speaking practice to the ladder.");
	}
}
