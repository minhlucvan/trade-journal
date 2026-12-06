import { asc, eq } from "drizzle-orm";
import { db, folders } from "@/db";
import { bad, handler, ok } from "@/server/api";
import { newId, nowIso } from "@/server/ids";

/** LOCAL PATCH (FinCAS): the folder list on its own (also returned by GET /api/notes). */
export const GET = handler(async () =>
  ok({ folders: db.select().from(folders).orderBy(asc(folders.createdAt)).all() }),
);

export const POST = handler(async (request: Request) => {
  const body: unknown = await request.json();
  const name = body && typeof body === "object" && "name" in body ? body.name : null;
  if (typeof name !== "string" || !name.trim()) return bad("Enter a folder name.");
  if (name.trim().length > 100) return bad("Folder names must be 100 characters or fewer.");
  // LOCAL PATCH (FinCAS): optional nesting. Absent/null is top level, as before.
  const rawParent =
    body && typeof body === "object" && "parentId" in body ? body.parentId : undefined;
  if (rawParent !== undefined && rawParent !== null && typeof rawParent !== "string")
    return bad("parentId must be a folder id or null.");
  const parentId = rawParent ? rawParent : null;
  if (parentId) {
    if (parentId === "all") return bad("Folders cannot be nested under All notes.");
    const parent = db.select().from(folders).where(eq(folders.id, parentId)).get();
    if (!parent) return bad("Parent folder not found.", 404);
  }
  const id = newId();
  db.insert(folders)
    .values({ id, name: name.trim(), kind: "user", parentId, createdAt: nowIso() })
    .run();
  return ok({ id });
});
