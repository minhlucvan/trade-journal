/**
 * LOCAL PATCH (FinCAS): one strategy's detail document.
 *
 * FinCAS (`libs/journalexport/strategy_detail.py`, run by the journal sync) writes one
 * `<slug>.json` per strategy into `public/strategy/`. Next.js serves `public/` as it was at
 * boot, so a strategy that appears later would 404 until a restart; reading the file here
 * on each request serves it the moment it is written, behind the session like every API.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { bad, handler, ok } from "@/server/api";

type Params = { params: Promise<{ slug: string }> };

const SLUG = /^[a-z0-9][a-z0-9._-]{0,120}$/;

const roots = () =>
  [
    process.env.FINCAS_STRATEGY_DIR,
    path.join(process.cwd(), "apps", "web", "public", "strategy"),
    path.join(process.cwd(), "public", "strategy"),
  ].filter((p): p is string => Boolean(p));

export const GET = handler(async (_request: Request, { params }: Params) => {
  const { slug } = await params;
  if (!SLUG.test(slug) || slug.includes("..")) return bad("Bad strategy name", 400);
  for (const root of roots()) {
    try {
      const text = await fs.readFile(path.join(root, `${slug}.json`), "utf8");
      return ok(JSON.parse(text));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  return bad("FinCAS has no detail for this strategy yet. It is written by the journal sync after the close.", 404);
});
