/**
 * GET /api/notes — every note, newest first (src/server/notes.ts).
 * POST /api/notes {title?, body?, links?} — a new note; links are any http(s) addresses.
 * PATCH /api/notes?id= {title?, body?, links?} — change a note; links replaces the whole list.
 * DELETE /api/notes?id= — move a note to notes-trash.jsonl.
 */

import { apiRoute, readJsonBody } from "@/src/server/api-route";
import { createNote, listNotes, removeNote, updateNote } from "@/src/server/notes";

export const dynamic = "force-dynamic";

type NoteBody = { title?: unknown; body?: unknown; links?: unknown } | null;

const idOf = (req: Request) => new URL(req.url).searchParams.get("id")?.slice(0, 64) ?? null;

export const GET = apiRoute(async function GET() {
	return Response.json({ notes: listNotes() });
});

export const POST = apiRoute(async function POST(req: Request) {
	const out = await createNote((await readJsonBody(req)) as NoteBody);
	if (!out.ok) return Response.json({ message: out.message }, { status: out.status });
	return Response.json({ note: out.note });
});

export const PATCH = apiRoute(async function PATCH(req: Request) {
	const id = idOf(req);
	if (!id) return Response.json({ message: "id is required" }, { status: 400 });
	const out = await updateNote(id, (await readJsonBody(req)) as NoteBody);
	if (!out.ok) return Response.json({ message: out.message }, { status: out.status });
	return Response.json({ note: out.note });
});

export const DELETE = apiRoute(async function DELETE(req: Request) {
	const id = idOf(req);
	if (!id) return Response.json({ message: "id is required" }, { status: 400 });
	if (!removeNote(id)) return Response.json({ message: "No such note" }, { status: 404 });
	return Response.json({ ok: true });
});
