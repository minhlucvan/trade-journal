import { asc, desc, eq } from "drizzle-orm";
import { db, folders, notes } from "@/db";
import { bad, handler, ok } from "@/server/api";
import { newId, nowIso } from "@/server/ids";
import { contentProblem, isNoteFormat } from "@/lib/note-format";

export const GET = handler(async (request: Request) => {
  const url = new URL(request.url);
  const folderId = url.searchParams.get("folder");
  const search = url.searchParams.get("q")?.toLowerCase();
  const tag = url.searchParams.get("tag");
  const sort = url.searchParams.get("sort") ?? "updated";
  // LOCAL PATCH (FinCAS): `lite=1` leaves html/pdf bodies out (the UI fetches them per note
  // through /api/notes/{id}/raw); `content` is "" for those and `size` states its length.
  const lite = url.searchParams.get("lite") === "1";

  let rows =
    folderId && folderId !== "all"
      ? db.select().from(notes).where(eq(notes.folderId, folderId)).all()
      : db.select().from(notes).all();

  if (search) {
    rows = rows.filter(
      (row) =>
        row.title.toLowerCase().includes(search) ||
        (row.format !== "pdf" && row.content.toLowerCase().includes(search)),
    );
  }
  if (tag) {
    rows = rows.filter((row) => {
      try {
        return ((JSON.parse(row.tagsJson ?? "[]") as string[]) ?? []).includes(tag);
      } catch {
        return false;
      }
    });
  }
  rows.sort((a, b) =>
    sort === "created"
      ? b.createdAt.localeCompare(a.createdAt)
      : sort === "title"
        ? a.title.localeCompare(b.title)
        : b.updatedAt.localeCompare(a.updatedAt),
  );

  const folderRows = db.select().from(folders).orderBy(asc(folders.createdAt)).all();
  const out = lite
    ? rows.map((row) =>
        row.format === "markdown"
          ? { ...row, size: row.content.length }
          : { ...row, content: "", size: row.content.length },
      )
    : rows;
  return ok({ notes: out, folders: folderRows });
});

interface CreateNoteBody {
  folderId?: string;
  title?: string;
  content?: string;
  tags?: string[];
  tradeKey?: string;
  dayDate?: string;
  format?: unknown;
}

export const POST = handler(async (request: Request) => {
  const body = (await request.json()) as CreateNoteBody;
  if (body.format !== undefined && body.format !== null && !isNoteFormat(body.format))
    return bad('format must be "markdown", "html" or "pdf".');
  const format = isNoteFormat(body.format) ? body.format : "markdown";
  const problem = contentProblem(format, body.content ?? "");
  if (problem) return bad(problem);
  const id = newId();
  const now = nowIso();
  db.insert(notes)
    .values({
      id,
      folderId: body.folderId ?? "my-notes",
      title: body.title ?? "",
      content: body.content ?? "",
      format,
      tagsJson: body.tags ? JSON.stringify(body.tags) : null,
      tradeKey: body.tradeKey ?? null,
      dayDate: body.dayDate ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return ok({ id });
});
