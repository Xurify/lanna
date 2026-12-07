const shared = new Map<string, { at: number; value: Promise<unknown> }>();

export function sharedJson<T>(url: string, windowMs = 1500): Promise<T> {
	const hit = shared.get(url);
	if (hit && Date.now() - hit.at < windowMs) return hit.value as Promise<T>;
	const value = fetch(url).then((r) => {
		if (!r.ok) throw new Error(`status ${r.status}`);
		return r.json() as Promise<T>;
	});
	shared.set(url, { at: Date.now(), value });
	value.catch(() => shared.delete(url));
	return value;
}
