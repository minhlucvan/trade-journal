/**
 * LOCAL PATCH (FinCAS): a note's document as its own bytes.
 *
 *   html      text/html under a CSP `sandbox` (scripts run; the document never holds the
 *             app's origin, so it cannot read the session cookie or call the API as the user),
 *             with an in-memory localStorage shim for the opaque origin (lib/note-format.ts)
 *   pdf       application/pdf, decoded from the stored data URL, for the browser's viewer
 *   markdown  text/plain
 *
 * `?download=1` sends it as an attachment. Auth is the journal's own (handler()).
 */
import { eq } from "drizzle-orm";
import { db, notes } from "@/db";
import { bad, handler } from "@/server/api";
import { decodePdf, SANDBOX_CSP, withSandboxShim } from "@/lib/note-format";

type Params = { params: Promise<{ id: string }> };

const disposition = (kind: "inline" | "attachment", title: string, ext: string) => {
  const name = `${(title || "note").replace(/[\\/:*?"<>|\r\n]+/g, " ").trim() || "note"}.${ext}`;
  const ascii = name.replace(/[^\x20-\x7e]/g, "_");
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
};

export const GET = handler(async (request: Request, { params }: Params) => {
  const { id } = await params;
  const note = db.select().from(notes).where(eq(notes.id, id)).get();
  if (!note) return bad("Note not found", 404);
  const download = new URL(request.url).searchParams.get("download") === "1";
  const etag = `"${note.id}-${note.updatedAt}"`;
  const headers = new Headers({
    "Cache-Control": "private, no-cache",
    ETag: etag,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  });
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  const kind = download ? "attachment" : "inline";

  if (note.format === "pdf") {
    const bytes = decodePdf(note.content);
    if (!bytes) return bad("This note holds no PDF data.", 422);
    headers.set("Content-Type", "application/pdf");
    headers.set("Content-Disposition", disposition(kind, note.title, "pdf"));
    headers.set("Content-Length", String(bytes.length));
    return new Response(new Uint8Array(bytes), { headers });
  }
  if (note.format === "html") {
    headers.set("Content-Type", "text/html; charset=utf-8");
    headers.set("Content-Security-Policy", SANDBOX_CSP);
    headers.set("Content-Disposition", disposition(kind, note.title, "html"));
    // A download is the stored document byte for byte; the inline view gets the storage shim.
    return new Response(download ? note.content : withSandboxShim(note.content), { headers });
  }
  headers.set("Content-Type", "text/plain; charset=utf-8");
  headers.set("Content-Disposition", disposition(kind, note.title, "md"));
  return new Response(note.content, { headers });
});
