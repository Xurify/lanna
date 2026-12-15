import { apiRoute } from "@/src/server/api-route";
import { vetDrillForActiveLanguage } from "@/src/server/practice-drill";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DECLARE_WIDGETS_DIR } from "@/config";
import { isPracticeWidget } from "@/src/core";

export const dynamic = "force-dynamic";

const MAX_WIDGET_BYTES = 256 * 1024;

export const POST = apiRoute({ maxBytes: MAX_WIDGET_BYTES }, async function POST(req: Request) {
	const raw = await req.text();
	if (!raw.trim()) return Response.json({ message: "widget source is required" }, { status: 400 });

	const kind = new URL(req.url).searchParams.get("kind") ?? "";
	const vetted = isPracticeWidget(kind) ? vetDrillForActiveLanguage(kind, raw) : null;
	if (vetted && vetted.dropped.length > 0)
		console.warn(`[declare-widget] ${kind} rows left out: ${vetted.dropped.join("; ")}`);
	const source = vetted?.source ?? raw;

	const hash = createHash("sha256").update(source).digest("hex").slice(0, 16);
	const file = path.join(DECLARE_WIDGETS_DIR, `${hash}.declare`);
	const exists = await fs.promises
		.access(file)
		.then(() => true)
		.catch(() => false);
	if (!exists) {
		await fs.promises.mkdir(DECLARE_WIDGETS_DIR, { recursive: true });
		await fs.promises.writeFile(file, source, "utf-8");
	}
	return Response.json({ url: `/api/declare-widget/${hash}`, source });
});
