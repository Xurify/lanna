interface TtlMemoOptions {
	ttlMs: number;
	max?: number;
	now?: () => number;
}

export class TtlMemo<V> {
	private readonly done = new Map<string, { at: number; value: V }>();
	private readonly running = new Map<string, Promise<V>>();
	private readonly ttlMs: number;
	private readonly max: number;
	private readonly now: () => number;

	constructor(opts: TtlMemoOptions) {
		this.ttlMs = opts.ttlMs;
		this.max = opts.max ?? 50;
		this.now = opts.now ?? Date.now;
	}

	peek(key: string): V | undefined {
		const hit = this.done.get(key);
		if (!hit) return undefined;
		if (this.now() - hit.at >= this.ttlMs) {
			this.done.delete(key);
			return undefined;
		}
		return hit.value;
	}

	set(key: string, value: V): void {
		this.done.delete(key);
		this.done.set(key, { at: this.now(), value });
		while (this.done.size > this.max) this.done.delete(this.done.keys().next().value as string);
	}

	run(key: string, load: () => Promise<V>): Promise<V> {
		const hit = this.peek(key);
		if (hit !== undefined) return Promise.resolve(hit);
		const shared = this.running.get(key);
		if (shared) return shared;
		const p = load().then(
			(value) => {
				if (this.running.get(key) === p) {
					this.running.delete(key);
					this.set(key, value);
				}
				return value;
			},
			(err: unknown) => {
				if (this.running.get(key) === p) this.running.delete(key);
				throw err;
			},
		);
		this.running.set(key, p);
		return p;
	}

	forget(prefix = ""): void {
		for (const k of [...this.done.keys()]) if (k.startsWith(prefix)) this.done.delete(k);
		for (const k of [...this.running.keys()]) if (k.startsWith(prefix)) this.running.delete(k);
	}

	get size(): number {
		return this.done.size;
	}
}
