"use client";

import * as React from "react";
import { Slot } from "@/components/ui/slot";

interface CollapsibleContextValue {
	open: boolean;
	toggle: () => void;
}

const CollapsibleContext = React.createContext<CollapsibleContextValue>({
	open: false,
	toggle: () => {},
});

interface CollapsibleProps extends React.ComponentProps<"div"> {
	open?: boolean;
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
}

function Collapsible({ open, defaultOpen = false, onOpenChange, children, ...props }: CollapsibleProps) {
	const [uncontrolled, setUncontrolled] = React.useState(defaultOpen);
	const isOpen = open !== undefined ? open : uncontrolled;
	const toggle = React.useCallback(() => {
		const next = !isOpen;
		if (open === undefined) setUncontrolled(next);
		onOpenChange?.(next);
	}, [isOpen, open, onOpenChange]);

	return (
		<CollapsibleContext.Provider value={{ open: isOpen, toggle }}>
			<div data-slot="collapsible" data-state={isOpen ? "open" : "closed"} {...props}>
				{children}
			</div>
		</CollapsibleContext.Provider>
	);
}

function CollapsibleTrigger({
	asChild = false,
	onClick,
	...props
}: React.ComponentProps<"button"> & { asChild?: boolean }) {
	const { open, toggle } = React.useContext(CollapsibleContext);
	const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
		onClick?.(event);
		if (!event.defaultPrevented) toggle();
	};
	if (asChild) {
		return (
			<Slot
				data-slot="collapsible-trigger"
				data-state={open ? "open" : "closed"}
				aria-expanded={open}
				onClick={handleClick as React.MouseEventHandler<HTMLElement>}
				{...(props as React.HTMLAttributes<HTMLElement>)}
			/>
		);
	}
	return (
		<button
			type="button"
			data-slot="collapsible-trigger"
			data-state={open ? "open" : "closed"}
			aria-expanded={open}
			onClick={handleClick}
			{...props}
		/>
	);
}

function CollapsibleContent({ children, ...props }: React.ComponentProps<"div">) {
	const { open } = React.useContext(CollapsibleContext);
	if (!open) return null;
	return (
		<div data-slot="collapsible-content" data-state="open" {...props}>
			{children}
		</div>
	);
}

export { Collapsible, CollapsibleTrigger, CollapsibleContent };
