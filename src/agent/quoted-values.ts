interface FieldSchema {
	type?: string;
	const?: unknown;
	anyOf?: FieldSchema[];
}

function accepts(field: FieldSchema, value: unknown): boolean {
	if (field.anyOf) return field.anyOf.some((option) => accepts(option, value));
	if ("const" in field) return field.const === value;
	switch (field.type) {
		case "null":
			return value === null;
		case "integer":
			return Number.isInteger(value);
		case "array":
			return Array.isArray(value);
		default:
			return typeof value === field.type;
	}
}

function parsed(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return text;
	}
}

// Some models send a tool argument as JSON inside a string: "true" for true, "[\"dom\"]" for ["dom"].
export function decodeQuotedValues(input: unknown, schema: { properties?: Record<string, FieldSchema> }): unknown {
	if (typeof input !== "object" || input === null || Array.isArray(input)) return input;
	const decoded = Object.entries(input).map(([key, value]) => {
		const field = schema.properties?.[key];
		if (!field || typeof value !== "string" || accepts(field, value)) return [key, value];
		const candidate = parsed(value);
		return [key, accepts(field, candidate) ? candidate : value];
	});
	return Object.fromEntries(decoded);
}
