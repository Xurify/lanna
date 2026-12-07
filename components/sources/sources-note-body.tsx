"use client";

import Link from "next/link";
import { featureById, sourcesOf, sourceUrl, type Source } from "@/src/core";

const CHECKED: Record<Source["checked"], string> = {
	read: "abstract read",
	doi: "link checked",
	listed: "no link: cited from our notes",
};

export function SourceItem({ source }: { source: Source }) {
	const url = sourceUrl(source);
	return (
		<li className="font-prose text-[14px] leading-snug text-ink-2" data-testid="source-item" id={`src-${source.id}`}>
			<span className="font-[550] text-foreground">{source.cite}.</span> {source.title}.{" "}
			<span className="text-ink-3">{source.venue}.</span>{" "}
			{url ? (
				<a
					href={url}
					target="_blank"
					rel="noopener noreferrer"
					className="whitespace-nowrap text-ink-2 underline decoration-line-2 underline-offset-[3px] hover:text-foreground"
				>
					doi.org/{source.doi}
				</a>
			) : null}
			<span className="block font-ui text-xs text-ink-3">
				{source.kind} · {CHECKED[source.checked]}
				{source.says ? ` · ${source.says}` : ""}
			</span>
		</li>
	);
}

export function SourcesNoteBody({ feature, id }: { feature: string; id: string }) {
	const found = featureById(feature);
	if (!found) return null;
	const sources = sourcesOf(found);
	return (
		<div id={id} className="mt-2 flex flex-col gap-4 pb-1">
			<div>
				<p className="font-ui text-xs font-semibold text-ink-3">What the research found</p>
				<p className="mt-1 font-prose text-[15px] leading-relaxed text-ink-2">{found.evidence}</p>
			</div>
			<div>
				<p className="font-ui text-xs font-semibold text-ink-3">What it did not show</p>
				<p className="mt-1 font-prose text-[15px] leading-relaxed text-ink-2">{found.limits}</p>
			</div>
			<div>
				<p className="font-ui text-xs font-semibold text-ink-3">The app&apos;s own choices</p>
				<p className="mt-1 font-prose text-[15px] leading-relaxed text-ink-2">{found.ours}</p>
			</div>
			<ul className="flex flex-col gap-2.5">
				{sources.map((source) => (
					<SourceItem key={source.id} source={source} />
				))}
			</ul>
			<p className="font-ui text-xs text-ink-3">
				<Link
					href={`/sources#${found.id}`}
					className="underline decoration-line-2 underline-offset-[3px] hover:text-ink-2"
				>
					All sources, by feature
				</Link>
			</p>
		</div>
	);
}
