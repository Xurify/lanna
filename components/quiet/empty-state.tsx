import { cn } from "@/lib/utils";
import { SettingsLink } from "@/components/settings/settings-link";

export function EmptyState({
	title,
	children,
	action,
	secondary,
	className,
	testid,
}: {
	title: string;
	children: React.ReactNode;
	action?: React.ReactNode;
	secondary?: React.ReactNode;
	className?: string;
	testid?: string;
}) {
	return (
		<section
			className={cn("max-w-[560px]", className)}
			data-testid={testid}
			aria-labelledby={testid ? `${testid}-title` : undefined}
		>
			<h2
				id={testid ? `${testid}-title` : undefined}
				className="text-[20px] font-semibold leading-[1.25] tracking-[-0.018em] text-foreground"
			>
				{title}
			</h2>
			<div className="q-line dim mt-1.5 !text-[15px] [&_p+p]:mt-2">{children}</div>
			{(action || secondary) && (
				<div className="q-acts" style={{ marginTop: 16 }}>
					{action}
					{secondary}
				</div>
			)}
		</section>
	);
}

export function KeyNote({ children = "New ones are written with an AI key." }: { children?: React.ReactNode }) {
	return (
		<p className="q-needs" data-testid="key-note">
			<span>
				{children}{" "}
				<SettingsLink keys className="text-ink-2 underline decoration-line-2 underline-offset-[3px]">
					Add one in Settings → API keys.
				</SettingsLink>
			</span>
		</p>
	);
}

export function AddKeyButton({ label = "Add an AI key" }: { label?: string }) {
	return (
		<SettingsLink keys className="q-btn primary">
			{label}
		</SettingsLink>
	);
}
