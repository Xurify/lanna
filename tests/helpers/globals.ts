export function patchGlobals(overrides: Record<string, unknown>): () => void {
	const previous = new Map<string, PropertyDescriptor | undefined>();
	for (const [key, value] of Object.entries(overrides)) {
		previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
		Object.defineProperty(globalThis, key, {
			configurable: true,
			writable: true,
			enumerable: true,
			value,
		});
	}
	return () => {
		for (const [key, descriptor] of previous) {
			if (descriptor) {
				Object.defineProperty(globalThis, key, descriptor);
			} else {
				delete (globalThis as Record<string, unknown>)[key];
			}
		}
	};
}

export function patchEnv(overrides: Record<string, string | undefined>): () => void {
	const previous = new Map<string, string | undefined>();
	for (const [key, value] of Object.entries(overrides)) {
		previous.set(key, process.env[key]);
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
	return () => {
		for (const [key, value] of previous) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
	};
}
