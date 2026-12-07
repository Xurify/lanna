import { apiRoute } from "@/src/server/api-route";
import {
	LEARNER_IMAGE_MAX_BYTES,
	LearnerImageError,
	learnerImageDir,
	saveLearnerImage,
} from "@/src/server/learner-images";
import * as fs from "node:fs/promises";
import * as path from "node:path";

export const dynamic = "force-dynamic";

export const POST = apiRoute({ maxBytes: LEARNER_IMAGE_MAX_BYTES + 64 * 1024 }, async function POST(req: Request) {
	let file: File;
	try {
		const form = await req.formData();
		const entry = form.get("file");
		if (!(entry instanceof File)) return Response.json({ message: "file is required" }, { status: 400 });
		file = entry;
	} catch {
		return Response.json({ message: "bad request" }, { status: 400 });
	}
	try {
		return Response.json(await saveLearnerImage(new Uint8Array(await file.arrayBuffer()), file.name));
	} catch (err) {
		if (err instanceof LearnerImageError) return Response.json({ message: err.message }, { status: 400 });
		throw err;
	}
});

const IMAGE_TYPES: Record<string, string> = {
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".gif": "image/gif",
	".webp": "image/webp",
	".bmp": "image/bmp",
};

const SAVED_IMAGE_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}\.(?:png|jpe?g|gif|webp|bmp)$/i;
/** Windows opens a device for these names whatever the extension. */
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i;

export const GET = apiRoute(async function GET(req: Request) {
	const url = new URL(req.url);
	const fileName = url.searchParams.get("file");
	if (!fileName) return new Response("file is required", { status: 400 });
	if (!SAVED_IMAGE_NAME.test(fileName) || WINDOWS_DEVICE.test(fileName))
		return new Response("Not found", { status: 404 });
	const dir = learnerImageDir();
	const filePath = path.join(dir, fileName);
	try {
		const link = await fs.lstat(filePath);
		if (!link.isFile()) return new Response("Not found", { status: 404 });
		const buf = await fs.readFile(filePath);
		return new Response(buf, {
			headers: {
				"Content-Type": IMAGE_TYPES[path.extname(fileName).toLowerCase()]!,
				"Cache-Control": "private, max-age=31536000, immutable",
				"X-Content-Type-Options": "nosniff",
			},
		});
	} catch {
		return new Response("Not found", { status: 404 });
	}
});
