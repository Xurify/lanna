import type { Metadata } from "next";
import { PairForm } from "@/components/pair/pair-form";

export const metadata: Metadata = {
	title: "Pair this device",
	robots: { index: false, follow: false },
};

export default async function PairPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
	const { next } = await searchParams;
	return <PairForm next={safeNext(typeof next === "string" ? next : undefined)} />;
}

function safeNext(path: string | undefined): string {
	if (!path || !path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\") || path.startsWith("/pair"))
		return "/";
	return path;
}
