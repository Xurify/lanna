import type { ReactNode } from "react";
import Link from "next/link";
import { LannaMark } from "@/components/lanna-mark";

interface BlankPageProps {
	title: string;
	line: string;
	problem?: string;
	testid?: string;
	children?: ReactNode;
}

export function BlankPage({ title, line, problem, testid, children }: BlankPageProps) {
	return (
		<div data-testid={testid} className="flex min-h-dvh items-center justify-center px-6 pb-16">
			<div className="w-full max-w-md">
				<LannaMark className="h-12 text-foreground" />
				<h1 className="mt-7 font-ui text-3xl font-semibold tracking-[-0.025em] text-balance text-foreground">
					{title}
				</h1>
				<p className="mt-2 text-base leading-relaxed text-pretty text-ink-2">{line}</p>
				<div className="mt-7 flex flex-wrap gap-2">
					{children}
					<Link href="/" className={children ? "q-btn sec" : "q-btn primary"}>
						Back to Today
					</Link>
				</div>
				{problem && (
					<p role="alert" className="mt-4 text-sm text-pretty text-miss">
						{problem}
					</p>
				)}
			</div>
		</div>
	);
}
