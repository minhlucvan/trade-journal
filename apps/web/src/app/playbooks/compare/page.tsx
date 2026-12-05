"use client";

/**
 * LOCAL PATCH (FinCAS): compare strategies side by side — `/playbooks/compare?ids=a,b&src=replay`.
 *
 * Reads the same per-strategy documents the strategy dashboard reads (`/api/fincas/strategy/<slug>`,
 * written by `libs/journalexport/strategy_detail.py`) and lays one record source (live, paper,
 * replay, replay forward) of several strategies next to each other: the stat table, overlaid
 * equity, drawdown and rolling-20 curves, net by year and by recent month, and the pairwise
 * correlations FinCAS already computed. It computes nothing but rebasing a curve to a common
 * start and picking which cell in a row is best. A figure FinCAS could not establish is "–".
 */
import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import * as echarts from "echarts/core";
import { DataZoomComponent, LegendComponent } from "echarts/components";
import type { EChartsOption } from "echarts";
import { ArrowLeft, GitCompare, Plus, X } from "lucide-react";
import { FilterBar } from "@/components/filter-bar";
import { EChart } from "@/components/charts/echart";
import { useVizTokens, type VizTokens } from "@/components/charts/tokens";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { acquireJson } from "@/lib/api-request";
import { strategySlug } from "@/lib/strategy-slug";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";

echarts.use([DataZoomComponent, LegendComponent]);

// ── the slice of the strategy document this page reads ───────────────────────

type N = number | null;
interface Series {
  net: number;
  sessions: number;
  first: string;
  last: string;
  hit: N;
  profit_factor: N;
  avg: number;
  avg_win: N;
  avg_loss: N;
  payoff: N;
  best: { day: string; pnl: number };
  worst: { day: string; pnl: number };
  sd: N;
  sharpe: N;
  sortino: N;
  t_stat: N;
  skew: N;
  max_dd: number;
  current_dd: number;
  longest_underwater: number;
  recovery_factor: N;
  streaks: { max_wins: number; max_losses: number; current: number };
  last20: number;
  last60: number;
  last30d: number;
  curve: [string, number, number][];
  rolling20: [string, number][];
  monthly: Record<string, number>;
  yearly: Record<string, { net: number; sessions: number; hit: N; worst: number }>;
}
interface Corr {
  strategy: string;
  r_all: N;
  r_250: N;
  r_60: N;
  r_shared: N;
  shared: number;
}
interface Doc {
  strategy: string;
  slug: string;
  generated_at: string;
  identity: { status: string | null };
  live: Series | null;
  paper: Series | null;
  replay: Series | null;
  replay_forward: Series | null;
  trades: { live: { contracts_avg: N } | null };
  correlation: { replay: Corr[]; live: { strategy: string; r: N; shared: number }[]; paper: { strategy: string; r: N; shared: number }[] };
}
interface Playbook {
  id: string;
  name: string;
  tradeCount: number;
}

const SOURCES = [
  { key: "replay", label: "Replay", note: "nightly replay since 2018, per contract, net of costs" },
  { key: "replay_forward", label: "Replay fwd", note: "replay from 2026-12-03 on, per contract" },
  { key: "live", label: "Live", note: "venue fills, net of fees, VND as traded (sizes differ by strategy)" },
  { key: "paper", label: "Paper", note: "desk paper, live fills removed, net of fees" },
] as const;
type SourceKey = (typeof SOURCES)[number]["key"];
const MAX = 8;

// ── formatting (same rules as the strategy dashboard) ───────────────────────

const sign = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "");
const m = (v: N | undefined, signed = true) => {
  if (v == null || !Number.isFinite(v)) return "–";
  const a = Math.abs(v);
  const s = signed ? sign(v) : v < 0 ? "−" : "";
  if (a >= 1e9) return `${s}${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${s}${(a / 1e6).toFixed(a >= 1e8 ? 0 : 1)}M`;
  if (a >= 1e3) return `${s}${Math.round(a / 1e3)}k`;
  return `${s}${Math.round(a)}`;
};
const full = (v: N | undefined) =>
  v == null ? "–" : `${sign(v)}${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const pct = (v: N | undefined, d = 0) => (v == null ? "–" : `${(v * 100).toFixed(d)}%`);
const x2 = (v: N | undefined) => (v == null ? "–" : v.toFixed(2));
const tone = (v: N | undefined) => (v == null || v === 0 ? "" : v > 0 ? "text-profit" : "text-loss");

// ── data ─────────────────────────────────────────────────────────────────────

type Loaded = { doc: Doc | null; error: string | null };

/** One strategy document per selected playbook, keyed by playbook id. */
function useDocs(selected: Playbook[]): Record<string, Loaded> {
  const [docs, setDocs] = useState<Record<string, Loaded>>({});
  const key = selected.map((p) => p.id).join(",");
  useEffect(() => {
    const requests = selected
      .filter((p) => !docs[p.id])
      .map((p) => {
        const r = acquireJson<Doc>(`/api/fincas/strategy/${strategySlug(p.name)}`);
        r.promise
          .then((doc) => setDocs((d) => ({ ...d, [p.id]: { doc, error: null } })))
          .catch((e: unknown) => {
            if (e instanceof DOMException && e.name === "AbortError") return;
            setDocs((d) => ({ ...d, [p.id]: { doc: null, error: e instanceof Error ? e.message : "Network error" } }));
          });
        return r;
      });
    return () => requests.forEach((r) => r.release());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return docs;
}

// ── page ─────────────────────────────────────────────────────────────────────

export default function ComparePage() {
  return (
    <Suspense>
      <Compare />
    </Suspense>
  );
}

function Compare() {
  const router = useRouter();
  const params = useSearchParams();
  const { data: list, error: listError } = useApi<{ playbooks: Playbook[] }>("/api/playbooks");
  const ids = useMemo(() => (params.get("ids") ?? "").split(",").filter(Boolean).slice(0, MAX), [params]);
  const src = (SOURCES.find((s) => s.key === params.get("src"))?.key ?? "replay") as SourceKey;
  const accounts = params.get("accounts");

  const byId = useMemo(() => Object.fromEntries((list?.playbooks ?? []).map((p) => [p.id, p])), [list]);
  const selected = useMemo(() => ids.map((i) => byId[i]).filter(Boolean) as Playbook[], [ids, byId]);
  const docs = useDocs(selected);
  const [picker, setPicker] = useState(false);

  const go = (next: { ids?: string[]; src?: SourceKey }) => {
    const q = new URLSearchParams();
    const nextIds = next.ids ?? ids;
    if (nextIds.length) q.set("ids", nextIds.join(","));
    q.set("src", next.src ?? src);
    if (accounts) q.set("accounts", accounts);
    router.replace(`/playbooks/compare?${q.toString()}`, { scroll: false });
  };
  const keep = accounts ? `?accounts=${encodeURIComponent(accounts)}` : "";

  /** Columns: every selected strategy, with its record for the chosen source (or why not). */
  const cols = selected.map((p, i) => {
    const l = docs[p.id];
    const s = (l?.doc?.[src] as Series | null | undefined) ?? null;
    return { p, i, doc: l?.doc ?? null, error: l?.error ?? null, loading: !l, s };
  });
  const withData = cols.filter((c) => c.s);
  const meta = SOURCES.find((x) => x.key === src)!;

  return (
    <div>
      <FilterBar
        title="Compare strategies"
        actions={
          <Button size="sm" onClick={() => setPicker(true)}>
            <Plus />
            Add strategy
          </Button>
        }
      />
      <div className="space-y-4 p-4">
        <Link href={`/playbooks${keep}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Playbooks
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {cols.map((c) => (
            <Chip key={c.p.id} color={c.i} name={c.p.name} href={`/playbooks/${encodeURIComponent(c.p.id)}${keep}`} onRemove={() => go({ ids: ids.filter((x) => x !== c.p.id) })} />
          ))}
          {selected.length < MAX && (
            <Button size="sm" variant="outline" className="h-7" onClick={() => setPicker(true)}>
              <Plus /> Add
            </Button>
          )}
          <div className="ml-auto flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Record</span>
            <Seg value={src} onChange={(v) => go({ src: v })} options={SOURCES.map((x) => ({ key: x.key, label: x.label }))} />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {meta.label}: {meta.note}.
          {src === "live" && " Live columns are VND at each strategy's own size: compare rates (won, PF, Sharpe, t) before totals."}
        </p>

        {!list && !listError && <p className="text-sm text-muted-foreground">Loading…</p>}
        {listError && <p className="text-sm text-loss">Could not load the playbooks ({listError}).</p>}
        {list && selected.length === 0 && (
          <Card>
            <CardContent className="flex flex-col items-start gap-3 pt-6 text-sm text-muted-foreground">
              <span>Pick two or more strategies to compare their history side by side.</span>
              <Button size="sm" onClick={() => setPicker(true)}>
                <GitCompare /> Choose strategies
              </Button>
            </CardContent>
          </Card>
        )}

        {cols.some((c) => !c.loading && !c.s) && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {cols
              .filter((c) => !c.loading && !c.s)
              .map((c) => (
                <span key={c.p.id}>
                  <b className="text-foreground">{c.p.name}</b>: {c.error ? `no FinCAS statistics (${c.error})` : `no ${meta.label.toLowerCase()} record`}
                </span>
              ))}
          </div>
        )}

        {withData.length > 0 && (
          <>
            <Section title="Side by side" sub="The best value in each row is highlighted. Hover a column header for the record's span.">
              <StatTable cols={withData.map((c) => ({ ...c, s: c.s! }))} src={src} />
            </Section>
            <EquitySection cols={withData.map((c) => ({ ...c, s: c.s! }))} />
            <Section title="Rolling 20-session P&L" sub="The sum of the last 20 traded sessions at each point, one line per strategy.">
              <LinesChart
                series={withData.map((c) => ({ name: c.p.name, color: c.i, data: c.s!.rolling20 }))}
                height={260}
                zeroLine
              />
            </Section>
            <div className="grid gap-4 xl:grid-cols-2">
              <Section title="Net by year">
                <PeriodTable cols={withData.map((c) => ({ ...c, s: c.s! }))} periods={years(withData.map((c) => c.s!))} value={(s, y) => s.yearly[y]?.net} />
              </Section>
              <Section title="Net by month, last 12">
                <PeriodTable cols={withData.map((c) => ({ ...c, s: c.s! }))} periods={lastMonths(withData.map((c) => c.s!), 12)} value={(s, k) => s.monthly[k]} />
              </Section>
            </div>
            {withData.length > 1 && (
              <Section
                title="Correlation between them"
                sub={
                  src === "live" || src === "paper"
                    ? `Daily ${src} P&L, as FinCAS computed it. A blank cell means the two never shared enough sessions.`
                    : "Daily replay P&L per contract, as FinCAS computed it (0 on a session a strategy did not trade). Near 1 means the same bet twice."
                }
              >
                <CorrMatrix cols={withData.map((c) => ({ ...c, s: c.s!, doc: c.doc! }))} src={src} />
              </Section>
            )}
          </>
        )}
      </div>

      <Picker
        open={picker}
        onOpenChange={setPicker}
        playbooks={list?.playbooks ?? []}
        selected={ids}
        onApply={(next) => {
          go({ ids: next });
          setPicker(false);
        }}
      />
    </div>
  );
}

// ── building blocks ──────────────────────────────────────────────────────────

function Section({ title, sub, children, right }: { title: string; sub?: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 space-y-0 pb-2">
        <div>
          <CardTitle className="text-base font-semibold text-foreground">{title}</CardTitle>
          {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
        </div>
        {right}
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  );
}

function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { key: T; label: string }[] }) {
  return (
    <div className="flex flex-wrap overflow-hidden rounded-md border text-xs">
      {options.map((o) => (
        <button
          key={o.key}
          onClick={() => onChange(o.key)}
          className={cn("px-2.5 py-1", value === o.key ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function useColor(i: number) {
  const t = useVizTokens();
  return t ? t.series[i % t.series.length] : "currentColor";
}

function Dot({ i }: { i: number }) {
  const c = useColor(i);
  return <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: c }} />;
}

function Chip({ color, name, href, onRemove }: { color: number; name: string; href: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border bg-muted/30 py-0.5 pl-2.5 pr-1 text-sm">
      <Dot i={color} />
      <Link href={href} className="hover:underline">
        {name}
      </Link>
      <button onClick={onRemove} className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={`Remove ${name}`}>
        <X className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}

// ── the stat table ───────────────────────────────────────────────────────────

type Col = { p: Playbook; i: number; s: Series; doc: Doc | null };
type Row = { label: string; f: (s: Series, c: Col) => string; v?: (s: Series, c: Col) => N; best?: "high" | "low"; toned?: boolean };

const ROWS: Row[] = [
  { label: "Net", f: (s) => full(s.net), v: (s) => s.net, best: "high", toned: true },
  { label: "Sessions traded", f: (s) => String(s.sessions), v: (s) => s.sessions },
  { label: "From → to", f: (s) => `${s.first} → ${s.last}` },
  { label: "Sessions won", f: (s) => pct(s.hit, 1), v: (s) => s.hit, best: "high" },
  { label: "Profit factor", f: (s) => x2(s.profit_factor), v: (s) => s.profit_factor, best: "high" },
  { label: "Average session", f: (s) => full(s.avg), v: (s) => s.avg, best: "high", toned: true },
  { label: "Average win", f: (s) => m(s.avg_win), v: (s) => s.avg_win, best: "high" },
  { label: "Average loss", f: (s) => m(s.avg_loss), v: (s) => s.avg_loss, best: "high" },
  { label: "Payoff (win ÷ loss)", f: (s) => x2(s.payoff), v: (s) => s.payoff, best: "high" },
  { label: "Session standard deviation", f: (s) => m(s.sd, false), v: (s) => s.sd, best: "low" },
  { label: "Best session", f: (s) => `${m(s.best.pnl)} (${s.best.day})`, v: (s) => s.best.pnl, best: "high" },
  { label: "Worst session", f: (s) => `${m(s.worst.pnl)} (${s.worst.day})`, v: (s) => s.worst.pnl, best: "high" },
  { label: "Sharpe (annualised)", f: (s) => x2(s.sharpe), v: (s) => s.sharpe, best: "high" },
  { label: "Sortino", f: (s) => x2(s.sortino), v: (s) => s.sortino, best: "high" },
  { label: "t-statistic", f: (s) => x2(s.t_stat), v: (s) => s.t_stat, best: "high" },
  { label: "Skew", f: (s) => x2(s.skew), v: (s) => s.skew, best: "high" },
  { label: "Max drawdown", f: (s) => m(s.max_dd), v: (s) => s.max_dd, best: "high" },
  { label: "Current drawdown", f: (s) => m(s.current_dd), v: (s) => s.current_dd, best: "high" },
  { label: "Longest under water", f: (s) => `${s.longest_underwater} sessions`, v: (s) => s.longest_underwater, best: "low" },
  { label: "Recovery factor", f: (s) => x2(s.recovery_factor), v: (s) => s.recovery_factor, best: "high" },
  { label: "Longest win / loss run", f: (s) => `${s.streaks.max_wins} / ${s.streaks.max_losses}` },
  { label: "Last 20 sessions", f: (s) => m(s.last20), v: (s) => s.last20, best: "high", toned: true },
  { label: "Last 60 sessions", f: (s) => m(s.last60), v: (s) => s.last60, best: "high", toned: true },
  { label: "Last 30 days", f: (s) => m(s.last30d), v: (s) => s.last30d, best: "high", toned: true },
];
const LIVE_ROWS: Row[] = [
  { label: "Average contracts (live)", f: (_, c) => x2(c.doc?.trades.live?.contracts_avg), v: (_, c) => c.doc?.trades.live?.contracts_avg ?? null },
];

function StatTable({ cols, src }: { cols: Col[]; src: SourceKey }) {
  const rows = src === "live" ? [...ROWS.slice(0, 2), ...LIVE_ROWS, ...ROWS.slice(2)] : ROWS;
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="sticky left-0 bg-card" />
            {cols.map((c) => (
              <TableHead key={c.p.id} className="min-w-[120px] text-right" title={`${c.s.first} → ${c.s.last}`}>
                <span className="inline-flex items-center justify-end gap-1.5">
                  <Dot i={c.i} />
                  <span className="max-w-[180px] truncate">{c.p.name}</span>
                </span>
                {c.doc?.identity.status && (
                  <div className="mt-0.5 text-[10px] font-normal text-muted-foreground">{c.doc.identity.status}</div>
                )}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const vals = cols.map((c) => (r.v ? r.v(c.s, c) : null));
            const finite = vals.filter((v): v is number => v != null && Number.isFinite(v));
            const target = r.best && cols.length > 1 && finite.length > 1 ? (r.best === "high" ? Math.max(...finite) : Math.min(...finite)) : null;
            const tied = target != null && finite.every((v) => v === target);
            return (
              <TableRow key={r.label}>
                <TableCell className="sticky left-0 whitespace-nowrap bg-card text-muted-foreground">{r.label}</TableCell>
                {cols.map((c, k) => (
                  <TableCell
                    key={c.p.id}
                    className={cn(
                      "whitespace-nowrap text-right tabular-nums",
                      r.toned && tone(vals[k]),
                      target != null && !tied && vals[k] === target && "bg-primary/10 font-semibold",
                    )}
                  >
                    {r.f(c.s, c)}
                  </TableCell>
                ))}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

// ── charts ───────────────────────────────────────────────────────────────────

const axisCommon = (t: VizTokens) => ({
  axisLine: { lineStyle: { color: t.baseline } },
  axisLabel: { color: t.inkMuted, fontSize: 10 },
  splitLine: { lineStyle: { color: t.gridline } },
});
const tooltipCommon = (t: VizTokens) => ({
  backgroundColor: t.card,
  borderColor: t.border,
  textStyle: { color: t.foreground, fontSize: 12 },
});

type Line = { name: string; color: number; data: [string, number][] };

function LinesChart({ series, height = 300, zeroLine = false, area = false, legend = true }: { series: Line[]; height?: number; zeroLine?: boolean; area?: boolean; legend?: boolean }) {
  const t = useVizTokens();
  const option = useMemo<EChartsOption | null>(() => {
    if (!t) return null;
    const longest = Math.max(0, ...series.map((s) => s.data.length));
    const zoom = longest > 160;
    return {
      tooltip: {
        trigger: "axis",
        ...tooltipCommon(t),
        valueFormatter: (v) => full(Number(v)),
      },
      legend: legend ? { top: 0, textStyle: { color: t.inkMuted, fontSize: 11 }, type: "scroll" } : undefined,
      grid: { left: 60, right: 14, top: legend ? 30 : 10, bottom: zoom ? 44 : 24 },
      xAxis: { type: "time", ...axisCommon(t) },
      yAxis: {
        type: "value",
        scale: !zeroLine,
        ...axisCommon(t),
        axisLabel: { color: t.inkMuted, fontSize: 10, formatter: (v: number) => m(v, false) },
      },
      dataZoom: zoom
        ? [
            { type: "inside" },
            { type: "slider", height: 14, bottom: 4, textStyle: { color: t.inkMuted } },
          ]
        : undefined,
      series: series.map((s) => {
        const c = t.series[s.color % t.series.length];
        return {
          name: s.name,
          type: "line" as const,
          data: s.data,
          showSymbol: false,
          lineStyle: { color: c, width: 1.6 },
          itemStyle: { color: c },
          areaStyle: area ? { color: c, opacity: 0.12 } : undefined,
          connectNulls: true,
        };
      }),
    };
  }, [series, t, zeroLine, area, legend]);
  if (!option) return <div style={{ height }} />;
  return <EChart option={option} height={height} />;
}

function EquitySection({ cols }: { cols: Col[] }) {
  const [mode, setMode] = useState<"full" | "common">("full");
  const start = cols.reduce((a, c) => (c.s.first > a ? c.s.first : a), "");
  const equity: Line[] = cols.map((c) => {
    if (mode === "full") return { name: c.p.name, color: c.i, data: c.s.curve.map((p) => [p[0], p[1]] as [string, number]) };
    // From the latest first session among them, each curve restarts at 0.
    const before = c.s.curve.filter((p) => p[0] < start);
    const base = before.length ? before[before.length - 1]![1] : 0;
    return { name: c.p.name, color: c.i, data: c.s.curve.filter((p) => p[0] >= start).map((p) => [p[0], p[1] - base] as [string, number]) };
  });
  const drawdown: Line[] = cols.map((c) => ({
    name: c.p.name,
    color: c.i,
    data: c.s.curve.filter((p) => mode === "full" || p[0] >= start).map((p) => [p[0], p[2]] as [string, number]),
  }));
  return (
    <Section
      title="Equity, overlaid"
      sub={
        mode === "full"
          ? "Cumulative net of each record over its own history."
          : `Every curve restarts at 0 on ${start}, the first session all of them have a record for. Drawdowns are each record's own.`
      }
      right={
        cols.length > 1 ? (
          <Seg
            value={mode}
            onChange={setMode}
            options={[
              { key: "full", label: "Own history" },
              { key: "common", label: "Common start" },
            ]}
          />
        ) : undefined
      }
    >
      <LinesChart series={equity} height={340} />
      <div className="text-xs font-medium text-muted-foreground">Drawdown</div>
      <LinesChart series={drawdown} height={180} legend={false} />
    </Section>
  );
}

// ── period tables ────────────────────────────────────────────────────────────

const years = (ss: Series[]) => Array.from(new Set(ss.flatMap((s) => Object.keys(s.yearly)))).sort().reverse();
const lastMonths = (ss: Series[], n: number) => Array.from(new Set(ss.flatMap((s) => Object.keys(s.monthly)))).sort().reverse().slice(0, n);

function PeriodTable({ cols, periods, value }: { cols: Col[]; periods: string[]; value: (s: Series, k: string) => number | undefined }) {
  if (!periods.length) return <p className="text-sm text-muted-foreground">No sessions.</p>;
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead />
            {cols.map((c) => (
              <TableHead key={c.p.id} className="text-right" title={c.p.name}>
                <span className="inline-flex items-center gap-1.5">
                  <Dot i={c.i} />
                  <span className="max-w-[110px] truncate">{c.p.name}</span>
                </span>
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {periods.map((k) => {
            const vals = cols.map((c) => value(c.s, k));
            const finite = vals.filter((v): v is number => v != null);
            const top = finite.length > 1 ? Math.max(...finite) : null;
            return (
              <TableRow key={k}>
                <TableCell className="whitespace-nowrap text-muted-foreground">{k}</TableCell>
                {cols.map((c, j) => (
                  <TableCell
                    key={c.p.id}
                    className={cn("text-right tabular-nums", tone(vals[j]), top != null && vals[j] === top && "bg-primary/10 font-semibold")}
                  >
                    {vals[j] == null ? "–" : m(vals[j]!)}
                  </TableCell>
                ))}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

// ── correlation ──────────────────────────────────────────────────────────────

function lookup(a: Doc, b: Doc, src: SourceKey, win: "all" | "250"): { r: N; shared: number } | null {
  if (src === "live" || src === "paper") {
    const hit = a.correlation[src].find((c) => c.strategy === b.strategy);
    return hit ? { r: hit.r, shared: hit.shared } : null;
  }
  const hit = a.correlation.replay.find((c) => c.strategy === b.strategy);
  return hit ? { r: win === "all" ? hit.r_all : hit.r_250, shared: hit.shared } : null;
}

function CorrMatrix({ cols, src }: { cols: (Col & { doc: Doc })[]; src: SourceKey }) {
  const [win, setWin] = useState<"all" | "250">("all");
  const replayish = src === "replay" || src === "replay_forward";
  const bg = (r: N) => {
    if (r == null) return undefined;
    const a = 0.08 + 0.6 * Math.min(1, Math.abs(r));
    return r >= 0 ? `rgba(208,59,59,${a})` : `rgba(17,151,226,${a})`;
  };
  return (
    <>
      {replayish && (
        <div className="flex items-center gap-2">
          <Seg
            value={win}
            onChange={setWin}
            options={[
              { key: "all", label: "Since 2018" },
              { key: "250", label: "Last 250" },
            ]}
          />
          {src === "replay_forward" && <span className="text-xs text-muted-foreground">The forward replay has no correlation of its own; this is the full replay&apos;s.</span>}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="border-separate border-spacing-1 text-xs">
          <thead>
            <tr>
              <th />
              {cols.map((c) => (
                <th key={c.p.id} className="max-w-[90px] px-1 text-center font-normal text-muted-foreground" title={c.p.name}>
                  <span className="inline-flex items-center gap-1">
                    <Dot i={c.i} />
                    <span className="max-w-[80px] truncate">{c.p.name}</span>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cols.map((a) => (
              <tr key={a.p.id}>
                <td className="whitespace-nowrap pr-2 text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <Dot i={a.i} />
                    {a.p.name}
                  </span>
                </td>
                {cols.map((b) => {
                  if (a.p.id === b.p.id)
                    return (
                      <td key={b.p.id} className="h-9 w-20 rounded bg-muted text-center text-muted-foreground">
                        1
                      </td>
                    );
                  const hit = lookup(a.doc, b.doc, src, win) ?? lookup(b.doc, a.doc, src, win);
                  return (
                    <td
                      key={b.p.id}
                      className="h-9 w-20 rounded text-center tabular-nums"
                      style={{ background: bg(hit?.r ?? null) }}
                      title={hit ? `${a.p.name} × ${b.p.name}: r ${x2(hit.r)} over ${hit.shared} shared sessions` : "not computed"}
                    >
                      {hit?.r == null ? "–" : hit.r.toFixed(2)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">Red is positive (move together), blue is negative (hedge each other). Hover a cell for the shared-session count.</p>
    </>
  );
}

// ── picker ───────────────────────────────────────────────────────────────────

function Picker({
  open,
  onOpenChange,
  playbooks,
  selected,
  onApply,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  playbooks: Playbook[];
  selected: string[];
  onApply: (ids: string[]) => void;
}) {
  const [draft, setDraft] = useState<string[]>(selected);
  const [q, setQ] = useState("");
  useEffect(() => {
    if (open) {
      setDraft(selected);
      setQ("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const shown = playbooks
    .filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  const toggle = (id: string) =>
    setDraft((d) => (d.includes(id) ? d.filter((x) => x !== id) : d.length >= MAX ? d : [...d, id]));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Choose strategies to compare</DialogTitle>
        </DialogHeader>
        <Input autoFocus placeholder="Search strategies…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="max-h-[50vh] space-y-0.5 overflow-y-auto rounded-md border p-1">
          {shown.map((p) => {
            const on = draft.includes(p.id);
            const full_ = !on && draft.length >= MAX;
            return (
              <label
                key={p.id}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted",
                  on && "bg-primary/10",
                  full_ && "cursor-not-allowed opacity-50",
                )}
              >
                <input type="checkbox" checked={on} disabled={full_} onChange={() => toggle(p.id)} className="h-4 w-4 accent-[var(--brand)]" />
                <span className="flex-1 truncate">{p.name}</span>
                <span className="text-xs tabular-nums text-muted-foreground">{p.tradeCount} trades</span>
              </label>
            );
          })}
          {!shown.length && <p className="p-2 text-sm text-muted-foreground">No strategy matches.</p>}
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="secondary">
            {draft.length} / {MAX} selected
          </Badge>
          {draft.length > 0 && (
            <button className="text-xs underline" onClick={() => setDraft([])}>
              Clear
            </button>
          )}
          <Button className="ml-auto" size="sm" onClick={() => onApply(draft)}>
            Compare
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
