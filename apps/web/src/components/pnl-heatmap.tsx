"use client";

/**
 * LOCAL PATCH (FinCAS): P&L heatmaps for Reports -- daily (a GitHub-style year grid), weekly
 * (years x ISO weeks) and monthly (years x months, the classic returns table) -- plus the
 * share of positive days/weeks/months, streaks, and a CSV export of the daily series for
 * portfolio work. Weeks and months are plain sums of the journal's own daily P&L.
 */
import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";

interface Day {
  date: string;
  netPnl: number;
  grossPnl: number;
  fees: number;
  trades: number;
  wins: number;
  losses: number;
}
interface Doc {
  days: Day[];
  timeZone: string;
  currencies: string[];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];

const fmt = (v: number) =>
  `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const compact = (v: number) => {
  const a = Math.abs(v);
  const s = a >= 1e9 ? `${(a / 1e9).toFixed(1)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(0)}k` : a.toFixed(0);
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${s}`;
};

/** ISO week (Mon-based) of a YYYY-MM-DD date, as [isoYear, week]. */
function isoWeek(date: string): [number, number] {
  const d = new Date(`${date}T12:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return [d.getUTCFullYear(), week];
}

/** A colour for a value against a scale anchored at the 95th percentile of |value|. */
function scaleOf(values: number[]) {
  const abs = values.map(Math.abs).filter((v) => v > 0).sort((a, b) => a - b);
  const p95 = abs.length ? abs[Math.min(abs.length - 1, Math.floor(abs.length * 0.95))]! : 1;
  return (v: number | undefined) => {
    if (v == null) return undefined;
    if (v === 0) return "color-mix(in srgb, var(--muted-foreground) 18%, transparent)";
    const k = Math.max(0.15, Math.min(1, Math.abs(v) / p95));
    return `color-mix(in srgb, var(${v > 0 ? "--profit-fill" : "--loss"}) ${Math.round(k * 100)}%, transparent)`;
  };
}

function streaks(values: number[]) {
  let win = 0, loss = 0, w = 0, l = 0;
  for (const v of values) {
    if (v > 0) { w += 1; l = 0; } else if (v < 0) { l += 1; w = 0; } else { w = 0; l = 0; }
    win = Math.max(win, w);
    loss = Math.max(loss, l);
  }
  return { win, loss };
}

export function PnlHeatmap({ query }: { query: string }) {
  const { data, error, loading } = useApi<Doc>(`/api/heatmap?${query}`);
  const [view, setView] = useState<"daily" | "weekly" | "monthly">("daily");
  const days = useMemo(() => (data?.days ?? []).filter((d) => d.trades > 0 || d.netPnl !== 0), [data]);
  const byDate = useMemo(() => new Map(days.map((d) => [d.date, d])), [days]);
  const years = useMemo(() => [...new Set(days.map((d) => Number(d.date.slice(0, 4))))].sort(), [days]);
  const [year, setYear] = useState<number | null>(null);
  const shownYear = year ?? years[years.length - 1] ?? new Date().getFullYear();

  const weeks = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of days) {
      const [y, w] = isoWeek(d.date);
      m.set(`${y}-${w}`, (m.get(`${y}-${w}`) ?? 0) + d.netPnl);
    }
    return m;
  }, [days]);
  const months = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of days) m.set(d.date.slice(0, 7), (m.get(d.date.slice(0, 7)) ?? 0) + d.netPnl);
    return m;
  }, [days]);

  const multi = (data?.currencies.length ?? 0) > 1;
  const currency = data?.currencies[0] ?? "";

  const exportCsv = () => {
    const rows = [["date", "net_pnl", "gross_pnl", "fees", "trades", "wins", "losses", "currency"]];
    for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date)))
      rows.push([d.date, String(d.netPnl), String(d.grossPnl), String(d.fees), String(d.trades), String(d.wins), String(d.losses), currency]);
    const blob = new Blob([rows.map((r) => r.join(",")).join("\n") + "\n"], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `fincas-daily-pnl-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (loading && !data) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!days.length) return <p className="text-sm text-muted-foreground">No closed trades in the current filter.</p>;

  const dv = days.map((d) => d.netPnl), wv = [...weeks.values()], mv = [...months.values()];
  const share = (v: number[]) => (v.length ? Math.round((100 * v.filter((x) => x > 0).length) / v.length) : 0);
  const sd = streaks([...days].sort((a, b) => a.date.localeCompare(b.date)).map((d) => d.netPnl));
  const best = days.reduce((a, b) => (b.netPnl > a.netPnl ? b : a));
  const worst = days.reduce((a, b) => (b.netPnl < a.netPnl ? b : a));

  return (
    <div className="space-y-3">
      {multi && (
        <p className="rounded-md bg-amber-500/15 px-2 py-1 text-xs text-amber-700 dark:text-amber-300">
          The filter mixes currencies ({data!.currencies.join(", ")}); sums across them are not meaningful. Select
          accounts in one currency.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {(["daily", "weekly", "monthly"] as const).map((v) => (
          <Button key={v} size="sm" variant={view === v ? "secondary" : "ghost"} onClick={() => setView(v)} className="capitalize">
            {v}
          </Button>
        ))}
        {view === "daily" && (
          <div className="flex flex-wrap gap-1">
            {years.map((y) => (
              <Button key={y} size="sm" variant={y === shownYear ? "outline" : "ghost"} className="h-7 px-2 tabular-nums" onClick={() => setYear(y)}>
                {y}
              </Button>
            ))}
          </div>
        )}
        <Button size="sm" variant="outline" className="ml-auto" onClick={exportCsv}>
          <Download /> Daily CSV
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
        <Stat label="Days up" value={`${share(dv)}%`} sub={`${days.length} trading days`} />
        <Stat label="Weeks up" value={`${share(wv)}%`} sub={`${wv.length} weeks`} />
        <Stat label="Months up" value={`${share(mv)}%`} sub={`${mv.length} months`} />
        <Stat label="Best day" value={compact(best.netPnl)} sub={best.date} className="text-profit" />
        <Stat label="Worst day" value={compact(worst.netPnl)} sub={worst.date} className="text-loss" />
        <Stat label="Streaks" value={`${sd.win}↑ / ${sd.loss}↓`} sub="longest winning / losing days" />
      </div>

      {view === "daily" && <DailyGrid year={shownYear} byDate={byDate} color={scaleOf(dv)} currency={currency} />}
      {view === "weekly" && <WeeklyGrid years={years} weeks={weeks} color={scaleOf(wv)} currency={currency} />}
      {view === "monthly" && <MonthlyTable years={years} months={months} color={scaleOf(mv)} currency={currency} />}
      <p className="text-xs text-muted-foreground">
        Journal P&amp;L for the current filter, by closing day ({data?.timeZone}). Weeks and months are sums of days. Colour
        is scaled to the 95th percentile of the view, so one outlier does not wash out the rest.
      </p>
    </div>
  );
}

function Stat({ label, value, sub, className }: { label: string; value: string; sub?: string; className?: string }) {
  return (
    <div className="rounded-lg border bg-muted/30 p-2">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("text-lg font-semibold tabular-nums", className)}>{value}</div>
      {sub && <div className="text-xs text-muted-foreground tabular-nums">{sub}</div>}
    </div>
  );
}

function DailyGrid({ year, byDate, color, currency }: { year: number; byDate: Map<string, Day>; color: (v?: number) => string | undefined; currency: string }) {
  const start = new Date(Date.UTC(year, 0, 1));
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  const cols: { date: string; inYear: boolean }[][] = [];
  const d = new Date(start);
  while (d.getUTCFullYear() <= year && !(d.getUTCFullYear() === year + 1)) {
    const col: { date: string; inYear: boolean }[] = [];
    for (let i = 0; i < 7; i++) {
      const key = d.toISOString().slice(0, 10);
      if (i < 5) col.push({ date: key, inYear: d.getUTCFullYear() === year });
      d.setUTCDate(d.getUTCDate() + 1);
    }
    cols.push(col);
    if (d.getUTCFullYear() > year) break;
  }
  const total = [...byDate.values()].filter((x) => x.date.startsWith(String(year))).reduce((s, x) => s + x.netPnl, 0);
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">
          {year} · <span className={total >= 0 ? "text-profit" : "text-loss"}>{fmt(total)} {currency}</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <div className="flex gap-[3px]">
          <div className="mr-1 flex flex-col gap-[3px] pt-4 text-[10px] text-muted-foreground">
            {WEEKDAYS.map((w) => (
              <div key={w} className="h-3 leading-3">{w}</div>
            ))}
          </div>
          {cols.map((col, ci) => {
            const first = col.find((c) => c.inYear && c.date.endsWith("-01")) ?? (ci === 0 ? col.find((c) => c.inYear) : undefined);
            return (
              <div key={ci} className="flex flex-col gap-[3px]">
                <div className="h-4 text-[10px] leading-4 text-muted-foreground">{first ? MONTHS[Number(first.date.slice(5, 7)) - 1] : ""}</div>
                {col.map((c) => {
                  const v = byDate.get(c.date);
                  return (
                    <div
                      key={c.date}
                      title={v ? `${c.date}: ${fmt(v.netPnl)} ${currency} · ${v.trades} trade(s), ${v.wins}W/${v.losses}L` : c.date}
                      className={cn("h-3 w-3 rounded-[2px]", !c.inYear && "opacity-0", !v && "bg-muted")}
                      style={v ? { background: color(v.netPnl) } : undefined}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

function WeeklyGrid({ years, weeks, color, currency }: { years: number[]; weeks: Map<string, number>; color: (v?: number) => string | undefined; currency: string }) {
  return (
    <Card>
      <CardContent className="overflow-x-auto pt-4">
        <table className="text-[10px]">
          <thead>
            <tr>
              <th className="pr-2 text-left font-normal text-muted-foreground">Year</th>
              {Array.from({ length: 53 }, (_, i) => (
                <th key={i} className="w-4 font-normal text-muted-foreground">{(i + 1) % 4 === 1 ? i + 1 : ""}</th>
              ))}
              <th className="pl-2 text-right font-normal text-muted-foreground">Total</th>
            </tr>
          </thead>
          <tbody>
            {[...years].reverse().map((y) => {
              const tot = Array.from({ length: 53 }, (_, i) => weeks.get(`${y}-${i + 1}`) ?? 0).reduce((a, b) => a + b, 0);
              return (
                <tr key={y}>
                  <td className="pr-2 tabular-nums text-muted-foreground">{y}</td>
                  {Array.from({ length: 53 }, (_, i) => {
                    const v = weeks.get(`${y}-${i + 1}`);
                    return (
                      <td key={i} className="p-[1px]">
                        <div
                          title={v != null ? `${y} W${i + 1}: ${fmt(v)} ${currency}` : `${y} W${i + 1}`}
                          className={cn("h-4 w-4 rounded-[2px]", v == null && "bg-muted")}
                          style={v != null ? { background: color(v) } : undefined}
                        />
                      </td>
                    );
                  })}
                  <td className={cn("pl-2 text-right tabular-nums", tot >= 0 ? "text-profit" : "text-loss")}>{compact(tot)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

function MonthlyTable({ years, months, color, currency }: { years: number[]; months: Map<string, number>; color: (v?: number) => string | undefined; currency: string }) {
  return (
    <Card>
      <CardContent className="overflow-x-auto pt-4">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-muted-foreground">
              <th className="py-1 pr-2 text-left font-normal">Year</th>
              {MONTHS.map((m) => (
                <th key={m} className="px-1 py-1 text-right font-normal">{m}</th>
              ))}
              <th className="px-1 py-1 text-right font-normal">Year</th>
              <th className="px-1 py-1 text-right font-normal">Months up</th>
            </tr>
          </thead>
          <tbody>
            {[...years].reverse().map((y) => {
              const vals = MONTHS.map((_, i) => months.get(`${y}-${String(i + 1).padStart(2, "0")}`));
              const present = vals.filter((v): v is number => v != null);
              const tot = present.reduce((a, b) => a + b, 0);
              return (
                <tr key={y} className="border-t">
                  <td className="py-1 pr-2 tabular-nums text-muted-foreground">{y}</td>
                  {vals.map((v, i) => (
                    <td key={i} className="px-[2px] py-[2px]">
                      <div
                        title={v != null ? `${y}-${MONTHS[i]}: ${fmt(v)} ${currency}` : ""}
                        className="rounded px-1 py-1 text-right tabular-nums"
                        style={v != null ? { background: color(v) } : undefined}
                      >
                        {v != null ? compact(v) : ""}
                      </div>
                    </td>
                  ))}
                  <td className={cn("px-1 text-right font-semibold tabular-nums", tot >= 0 ? "text-profit" : "text-loss")}>{compact(tot)}</td>
                  <td className="px-1 text-right tabular-nums text-muted-foreground">
                    {present.length ? `${present.filter((v) => v > 0).length}/${present.length}` : "–"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
