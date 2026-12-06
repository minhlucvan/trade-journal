import { eq } from "drizzle-orm";
import { db, notes } from "@/db";
import { bad, handler, ok } from "@/server/api";
import { nowIso } from "@/server/ids";
import { contentProblem, isNoteFormat } from "@/lib/note-format";

type Params = { params: Promise<{ id: string }> };

interface PatchNoteBody {
  title?: string;
  content?: string;
  tags?: string[];
  folderId?: string;
  /** LOCAL PATCH (FinCAS): "markdown" | "html" | "pdf"; omitted keeps the note's own. */
  format?: unknown;
}

/** LOCAL PATCH (FinCAS): one note, whole; `?lite=1` as in the listing (html/pdf body left out). */
export const GET = handler(async (request: Request, { params }: Params) => {
  const { id } = await params;
  const note = db.select().from(notes).where(eq(notes.id, id)).get();
  if (!note) return bad("Note not found", 404);
  if (new URL(request.url).searchParams.get("lite") === "1")
    return ok({
      note: {
        ...note,
        content: note.format === "markdown" ? note.content : "",
        size: note.content.length,
      },
    });
  return ok({ note });
});

export const PATCH = handler(async (request: Request, { params }: Params) => {
  const { id } = await params;
  const existing = db.select().from(notes).where(eq(notes.id, id)).get();
  if (!existing) return bad("Note not found", 404);
  const body = (await request.json()) as PatchNoteBody;
  if (body.format !== undefined && body.format !== null && !isNoteFormat(body.format))
    return bad('format must be "markdown", "html" or "pdf".');
  const format = isNoteFormat(body.format) ? body.format : existing.format;
  const content = body.content ?? existing.content;
  if (body.content !== undefined || body.format !== undefined) {
    const problem = isNoteFormat(format) ? contentProblem(format, content) : null;
    if (problem) return bad(problem);
  }
  db.update(notes)
    .set({
      title: body.title ?? existing.title,
      content,
      format,
      tagsJson: body.tags ? JSON.stringify(body.tags) : existing.tagsJson,
      folderId: body.folderId ?? existing.folderId,
      updatedAt: nowIso(),
    })
    .where(eq(notes.id, id))
    .run();
  return ok({ updated: true });
});

/** LOCAL PATCH (FinCAS): POST is accepted as an alias of PATCH, for clients without PATCH. */
export const POST = PATCH;

export const DELETE = handler(async (_request: Request, { params }: Params) => {
  const { id } = await params;
  db.delete(notes).where(eq(notes.id, id)).run();
  return ok({ deleted: true });
});
