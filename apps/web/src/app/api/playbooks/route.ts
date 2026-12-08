import { asc, eq } from "drizzle-orm";
import { archivedAccountIds } from "@/server/trades-query";
import { db, playbooks, trades } from "@/db";
import { bad, handler, ok } from "@/server/api";
import { newId, nowIso } from "@/server/ids";

export const GET = handler(() => {
  const rows = db.select().from(playbooks).orderBy(asc(playbooks.createdAt)).all();
  const counts = new Map<string, number>();
  // FinCAS: an archived account's trades are not counted (see archivedAccountIds).
  const archived = new Set(archivedAccountIds());
  for (const trade of db.select({ playbookId: trades.playbookId, accountId: trades.accountId }).from(trades).all()) {
    if (trade.playbookId && !archived.has(trade.accountId)) counts.set(trade.playbookId, (counts.get(trade.playbookId) ?? 0) + 1);
  }
  return ok({
    playbooks: rows.map((row) => ({
      ...row,
      rules: JSON.parse(row.rulesJson) as string[],
      tradeCount: counts.get(row.id) ?? 0,
    })),
  });
});

export const POST = handler(async (request: Request) => {
  const body = (await request.json()) as { name?: string; description?: string; rules?: string[] };
  if (!body.name) return bad("name is required");
  const id = newId();
  db.insert(playbooks)
    .values({
      id,
      name: body.name,
      description: body.description ?? "",
      rulesJson: JSON.stringify(body.rules ?? []),
      createdAt: nowIso(),
    })
    .run();
  return ok({ id });
});
