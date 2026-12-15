import * as React from "react";
import { cn } from "@/lib/utils";

function mergeRefs<T>(
	first: React.Ref<T> | undefined,
	second: React.Ref<T> | undefined,
): React.RefCallback<T> | undefined {
	if (!first && !second) return undefined;
	return (node: T) => {
		if (typeof first === "function") first(node);
		else if (first && typeof first === "object") (first as React.MutableRefObject<T | null>).current = node;
		if (typeof second === "function") second(node);
		else if (second && typeof second === "object") (second as React.MutableRefObject<T | null>).current = node;
	};
}

export function Slot({
	children,
	ref,
	...slotProps
}: React.HTMLAttributes<HTMLElement> & { children?: React.ReactNode; ref?: React.Ref<HTMLElement> }) {
	if (!React.isValidElement<Record<string, unknown>>(children)) return null;
	const childProps = children.props;
	const merged: Record<string, unknown> = { ...slotProps, ...childProps };

	for (const key of Object.keys(slotProps)) {
		const slotValue = (slotProps as Record<string, unknown>)[key];
		const childValue = childProps[key];
		if (key === "className") {
			merged.className = cn(slotValue as string | undefined, childValue as string | undefined);
		} else if (key === "style") {
			merged.style = {
				...(slotValue as React.CSSProperties | undefined),
				...(childValue as React.CSSProperties | undefined),
			};
		} else if (key.startsWith("on") && typeof slotValue === "function" && typeof childValue === "function") {
			merged[key] = (...args: unknown[]) => {
				(childValue as (...argumentsList: unknown[]) => void)(...args);
				(slotValue as (...argumentsList: unknown[]) => void)(...args);
			};
		}
	}

	const childRef = (children as React.ReactElement & { ref?: React.Ref<HTMLElement> }).ref;
	const combinedRef = mergeRefs(ref, childRef);
	if (combinedRef) merged.ref = combinedRef;

	return React.cloneElement(children, merged);
}
