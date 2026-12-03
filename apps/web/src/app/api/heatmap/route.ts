/**
 * LOCAL PATCH (FinCAS): every day's P&L for the current filters, for the Reports heatmaps.
 *
 * The same `dailyStats` the Calendar uses, over the whole filtered history instead of one
 * month, so a desk run for years can be read across years. Numbers are the journal's own.
 */
import { dailyStats, readFilters } from "@luxalgo/journal-core";
import { accounts, db } from "@/db";
import { handler, ok } from "@/server/api";
import { getTimeZone } from "@/server/settings";
import { queryTrades } from "@/server/trades-query";

export const GET = handler(async (request: Request) => {
  const params = new URL(request.url).searchParams;
  const timeZone = getTimeZone();
  const { trades } = queryTrades(readFilters(params));
  const days = dailyStats(trades, timeZone);
  const currencyByAccount = new Map(
    db.select({ id: accounts.id, currency: accounts.currency }).from(accounts).all().map((a) => [a.id, a.currency]),
  );
  const currencies = [
    ...new Set(
      trades
        .filter((t) => t.status !== "open" && t.closedAt)
        .map((t) => currencyByAccount.get(t.accountId) ?? "USD"),
    ),
  ].sort();
  return ok({ days, timeZone, currencies });
});
