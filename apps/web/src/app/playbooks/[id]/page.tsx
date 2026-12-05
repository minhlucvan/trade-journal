"use client";

/**
 * LOCAL PATCH (FinCAS): a playbook's detail page — the strategy dashboard.
 *
 * Everything quantitative is computed by FinCAS (`libs/journalexport/strategy_detail.py`) and
 * read from `/api/fincas/strategy/<slug>`: live, paper and replay kept apart and never summed,
 * trade-level statistics, live-vs-replay tracking, correlation to every other strategy, the
 * market split and today's planner decision. The journal's own trades for the playbook come
 * from `/api/trades`. This page lays the numbers out and computes nothing but widths and
 * colours. A figure FinCAS could not establish arrives as null and is shown as "–".
 */
import Link from "next/link";
import { Suspense, useMemo, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import * as echarts from "echarts/core";
import { ScatterChart } from "echarts/charts";
import { DataZoomComponent, LegendComponent, MarkLineComponent } from "echarts/components";
import type { EChartsOption } from "echarts";
import { AlertTriangle, ArrowLeft, Copy, ExternalLink, GitCompare } from "lucide-react";
import { FilterBar } from "@/components/filter-bar";
import { EChart } from "@/components/charts/echart";
import { useVizTokens, type VizTokens } from "@/components/charts/tokens";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { strategySlug } from "@/lib/strategy-slug";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";

echarts.use([ScatterChart, DataZoomComponent, LegendComponent, MarkLineComponent]);

// ── the document FinCAS writes ───────────────────────────────────────────────

type N = number | null;
interface Bucket {
  n: number;
  net: number;
  avg: number;
  hit: N;
}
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
  max_dd_from: string | null;
  max_dd_to: string | null;
  current_dd: number;
  longest_underwater: number;
  recovery_factor: N;
  streaks: { max_wins: number; max_losses: number; current: number };
  last20: number;
  last20_n: number;
  last60: number;
  last60_n: number;
  last30d: number;
  curve: [string, number, number][];
  rolling20: [string, number][];
  monthly: Record<string, number>;
  yearly: Record<string, { net: number; sessions: number; hit: N; worst: number }>;
  weekday: Record<string, { net: number; sessions: number; hit: N }>;
  histogram: { lo: number; hi: number; n: number }[];
}
interface ReplayTrades {
  trades: number;
  net: number;
  hit: N;
  expectancy: number;
  avg_win: N;
  avg_loss: N;
  payoff: N;
  largest_win: number;
  largest_loss: number;
  per_session: N;
  hold_minutes: { median: N; mean: N; p90: N };
  direction: Record<string, Bucket>;
  entry_time: Record<string, Bucket>;
  exit_reason: Record<string, Bucket>;
  streaks: { max_wins: number; max_losses: number; current: number };
  from: string;
  to: string;
}
interface LiveTrades {
  trades: number;
  net: number;
  fees: number;
  hit: N;
  expectancy: number;
  avg_win: N;
  avg_loss: N;
  payoff: N;
  avg_points: N;
  contracts_avg: N;
  hold_minutes: { median: number; mean: N } | null;
  direction: Record<string, Bucket>;
  entry_time: Record<string, Bucket>;
}
interface Trip {
  opened: string;
  closed: string;
  direction: string;
  contracts: number;
  entry: number;
  exit: number;
  points: number;
  gross: number;
  fees: number;
  net: number;
  hold_minutes: N;
  fills: number;
}
interface Corr {
  strategy: string;
  r_all: N;
  r_250: N;
  r_60: N;
  r_shared: N;
  shared: number;
  mismatches: N;
  duplicate: boolean;
  kind: "identical" | "near" | null;
}
interface Market {
  r: N;
  sessions: number;
  flat_band: number;
  by_move: Record<string, Bucket>;
  by_big_move: Record<string, Bucket>;
}
interface Doc {
  strategy: string;
  slug: string;
  generated_at: string;
  basis: Record<string, string>;
  identity: {
    status: string | null;
    description: string | null;
    rules: string[];
    frozen: {
      id: string;
      frozen: string;
      spec: string;
      in_sample: Record<string, string | number>;
      min_forward_trades: N;
      pass: string | null;
      reject: string | null;
    } | null;
    forward: { trades: number; min: number } | null;
    risk: { weight_pct?: number; session_loss_stop_vnd?: number; overlays?: { type: string; [k: string]: unknown }[] };
    flags: string[];
    consistency: {
      last60: number;
      last250: number;
      t250: N;
      months_positive: N;
      consistent: boolean;
      why_not: string[];
      r_book?: N;
    } | null;
  };
  planner: {
    day: string;
    environment: string;
    in_plan: boolean;
    armed?: boolean;
    contracts?: N;
    weight_pct?: N;
    session_stop_vnd?: N;
    ev_lcb_vnd?: N;
    recent_pnl_vnd?: N;
    refused?: string | null;
    window_sessions?: N;
    operator?: { gate_says?: string; held?: string; recent_p5_vnd?: N } | null;
    stood_down?: boolean;
  } | null;
  promotion: Promotion | null;
  live: Series | null;
  paper: Series | null;
  replay: Series | null;
  replay_forward: Series | null;
  /** The replay history in two parts, before and from `replay_era_split` (FinCAS, 2023-01-01). */
  replay_before?: Series | null;
  replay_after?: Series | null;
  replay_era_split?: string;
  trades: { replay: ReplayTrades | null; replay_250: ReplayTrades | null; live: LiveTrades | null; live_recent: Trip[] };
  tracking: {
    from: string;
    replay_sessions: number;
    shared: number;
    r: N;
    sign_agree: N;
    live_on_shared: number;
    replay_on_shared_per_contract: number;
    effective_contracts: N;
    current_contracts: N;
    skipped: { sessions: number; replay_per_contract: number; at_size: N; days: [string, number, N][] };
    live_only: { sessions: number; live: number; days: string[] };
    pairs: [string, number, number][];
  } | null;
  correlation: { replay: Corr[]; live: { strategy: string; r: N; shared: number }[]; paper: { strategy: string; r: N; shared: number }[] };
  market: { replay: Market | null; live: Market | null };
  unflat: { live: string[]; paper: string[] };
  duplicates: string[];
  notes: string[];
}
interface Promotion {
  verdict: "PASS" | "WAIT" | "FAIL";
  generated_at?: string;
  reasons: string[];
  numbers: {
    record_from: string | null;
    sessions: number;
    compared: number;
    traded_sessions: number;
    replay_traded_sessions: number;
    both_traded: number;
    pending_replay: string[];
    missing_replay: string[];
    missed: string[];
    extra: string[];
    sign_agree: N;
    correlation: N;
    paper_net_vnd: number;
    expected_net_vnd: number;
    tracking: N;
    worst_gap_vnd: N;
    entry_slip_median_ticks: N;
    entry_slip_p90_ticks: N;
    p1_sessions: string;
  };
  sessions: {
    day: string;
    paper: number;
    size: N;
    replay_per_contract?: number;
    expected?: number;
    gap?: number;
    paper_traded?: boolean;
    replay_traded?: boolean;
    entry_slip_ticks?: N;
    direction_match?: boolean | null;
    pending?: boolean;
  }[];
  edge: { last20?: number; last60?: number; last250?: number; t250?: N; planner_recency_60_positive?: boolean; replay_through?: string };
}
interface Playbook {
  id: string;
  name: string;
  description: string;
  rules: string[];
  tradeCount: number;
}
interface JournalTrade {
  key: string;
  symbol: string;
  direction: string;
  openedAt: string;
  closedAt: string | null;
  quantity: number;
  netPnl: number | null;
  accountId?: string;
}
interface JournalMetrics {
  closedTrades: number;
  netPnl: number;
  fees: number;
  winRate: N;
  dayWinRate: N;
  tradingDays: number;
  profitFactor: N;
  avgWin: N;
  avgLoss: N;
  expectancy: N;
  largestWin: number;
  largestLoss: number;
  maxWinStreak: number;
  maxLossStreak: number;
  maxDrawdown: number;
  avgDurationMs: N;
}

// ── formatting ───────────────────────────────────────────────────────────────

const sign = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "");
/** Compact VND: 42.5M, 905k, 1.23B. */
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
const ictTime = (iso: string) => iso.replace("T", " ").slice(0, 16);
/** A journal timestamp (UTC ISO) on the session's own clock. */
const ictStamp = (iso: string) => {
  const d = new Date(iso.endsWith("Z") || /[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh", hour12: false }).slice(0, 16);
};

const SOURCES = [
  { key: "live", label: "Live", note: "venue fills, net of fees, as traded" },
  { key: "paper", label: "Paper", note: "desk paper, live fills removed, net of fees" },
  { key: "replay", label: "Replay", note: "nightly replay since 2018, per contract, net" },
  { key: "replay_before", label: "Replay to 2022", note: "the replay before 2023-01-01, per contract, net" },
  { key: "replay_after", label: "Replay 2023 on", note: "the replay from 2023-01-01 on, per contract, net" },
  { key: "replay_forward", label: "Replay fwd", note: "replay from 2026-12-03 on, per contract" },
] as const;
type SourceKey = (typeof SOURCES)[number]["key"];

// ── page ─────────────────────────────────────────────────────────────────────

export default function PlaybookDetailPage() {
  return (
    <Suspense>
      <Detail />
    </Suspense>
  );
}

function Detail() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const { data: list, error: listError } = useApi<{ playbooks: Playbook[] }>("/api/playbooks");
  const playbook = list?.playbooks.find((p) => p.id === id) ?? null;
  const { data: doc, error } = useApi<Doc>(playbook ? `/api/fincas/strategy/${strategySlug(playbook.name)}` : null);
  const ids = useMemo(
    () => Object.fromEntries((list?.playbooks ?? []).map((p) => [p.name, p.id])),
    [list],
  );
  /** The document, when it carries any live, paper or replay record to chart. */
  const stats = doc && (doc.live || doc.paper || doc.replay) ? doc : null;
  const keep = params.get("accounts") ? `?accounts=${encodeURIComponent(params.get("accounts")!)}` : "";
  const back = `/playbooks${keep}`;

  return (
    <div>
      <FilterBar title={playbook?.name ?? "Playbook"} />
      <div className="space-y-4 p-4">
        <Link href={back} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Playbooks
        </Link>
        {!list && !listError && <p className="text-sm text-muted-foreground">Loading…</p>}
        {list && !playbook && <p className="text-sm">This playbook does not exist (it may have been deleted).</p>}
        {playbook && (
          <>
            <Header playbook={playbook} doc={doc} keep={keep} />
            {error && !doc && (
              <Card>
                <CardContent className="pt-6 text-sm text-muted-foreground">
                  No FinCAS statistics for this playbook ({error}). The journal&apos;s own record is below.
                </CardContent>
              </Card>
            )}
            <Tabs defaultValue="overview">
              <TabsList className="h-auto flex-wrap">
                <TabsTrigger value="overview">Overview</TabsTrigger>
                {stats && <TabsTrigger value="performance">Performance</TabsTrigger>}
                {stats && <TabsTrigger value="trades">Trades</TabsTrigger>}
                {doc?.tracking && <TabsTrigger value="tracking">Live vs replay</TabsTrigger>}
                {stats && <TabsTrigger value="correlation">Correlation &amp; market</TabsTrigger>}
                <TabsTrigger value="rule">Rule &amp; evidence</TabsTrigger>
                <TabsTrigger value="journal">Journal trades</TabsTrigger>
              </TabsList>
              <TabsContent value="overview" className="space-y-4">
                {stats ? (
                  <Overview doc={stats} />
                ) : (
                  <>
                    {doc?.planner && <PlannerCard p={doc.planner} />}
                    {doc && (
                      <p className="text-sm text-muted-foreground">
                        FinCAS has no live, paper or replay record under this name (a netted book or another desk keeps
                        its own). The journal&apos;s own record follows.
                      </p>
                    )}
                    <JournalRecord playbookId={id} keep={keep} compact />
                  </>
                )}
              </TabsContent>
              {stats && (
                <TabsContent value="performance" className="space-y-4">
                  <Performance doc={stats} />
                </TabsContent>
              )}
              {stats && (
                <TabsContent value="trades" className="space-y-4">
                  <Trades doc={stats} />
                </TabsContent>
              )}
              {doc?.tracking && (
                <TabsContent value="tracking" className="space-y-4">
                  <Tracking doc={doc} />
                </TabsContent>
              )}
              {stats && (
                <TabsContent value="correlation" className="space-y-4">
                  <Correlation doc={stats} ids={ids} keep={keep} />
                </TabsContent>
              )}
              <TabsContent value="rule" className="space-y-4">
                <RuleEvidence playbook={playbook} doc={doc} />
              </TabsContent>
              <TabsContent value="journal" className="space-y-4">
                <JournalRecord playbookId={id} keep={keep} />
              </TabsContent>
            </Tabs>
          </>
        )}
      </div>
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

function Tile({ label, value, sub, className }: { label: string; value: string; sub?: string; className?: string }) {
  return (
    <div className="rounded-lg border bg-muted/30 p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("mt-1 text-lg font-semibold tabular-nums", className)}>{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

function Stat({ label, value, className, title }: { label: string; value: string; className?: string; title?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-b border-dashed py-1 text-sm last:border-0" title={title}>
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("tabular-nums", className)}>{value}</span>
    </div>
  );
}

function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { key: T; label: string; disabled?: boolean }[] }) {
  return (
    <div className="flex flex-wrap overflow-hidden rounded-md border text-xs">
      {options.map((o) => (
        <button
          key={o.key}
          disabled={o.disabled}
          onClick={() => onChange(o.key)}
          className={cn(
            "px-2.5 py-1",
            value === o.key ? "bg-primary text-primary-foreground" : "hover:bg-muted",
            o.disabled && "cursor-not-allowed opacity-40 hover:bg-transparent",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function statusVariant(status: string | null | undefined) {
  if (status === "IN THE BOOK") return "default" as const;
  if (status === "LIVE CANDIDATE") return "outline" as const;
  return "secondary" as const;
}

/** The comparison page, opened on these playbooks (and the account filter, if any). */
const compareHref = (ids: string[], keep: string) => {
  const q = new URLSearchParams(keep.replace(/^\?/, ""));
  q.set("ids", ids.join(","));
  return `/playbooks/compare?${q.toString()}`;
};

// ── header ───────────────────────────────────────────────────────────────────

function Header({ playbook, doc, keep }: { playbook: Playbook; doc: Doc | null; keep: string }) {
  const status = doc?.identity.status;
  const desc = (doc?.identity.description ?? playbook.description ?? "").replace(/^[A-Z ,]+ · /, "");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-xl font-semibold tracking-tight">{playbook.name}</h2>
        {status && <Badge variant={statusVariant(status)}>{status}</Badge>}
        {doc?.planner?.in_plan && (
          <Badge variant={doc.planner.armed ? "default" : "secondary"} className={doc.planner.armed ? "bg-profit text-white" : undefined}>
            {doc.planner.armed ? `ARMED TODAY · ${doc.planner.contracts ?? "?"} ct` : "NOT ARMED TODAY"}
          </Badge>
        )}
        <span className="ml-auto text-xs text-muted-foreground">
          {playbook.tradeCount} journal trades{doc ? ` · FinCAS ${doc.generated_at}` : ""}
        </span>
        <Button asChild size="sm" variant="outline" className="h-8">
          <Link href={compareHref([playbook.id], keep)}>
            <GitCompare /> Compare
          </Link>
        </Button>
      </div>
      {desc && <p className="max-w-4xl text-sm text-muted-foreground">{desc}</p>}
      {doc && doc.duplicates.length > 0 && (
        <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-sm">
          <Copy className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            <b>Same bet as {doc.duplicates.join(", ")}.</b> In the replay their daily P&amp;L is identical on every session
            both traded, or correlates at 0.90 or more. Running two of them together doubles one position; it does not
            diversify the book.
          </span>
        </div>
      )}
      {doc?.identity.flags.map((f) => (
        <div key={f} className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>{f}</span>
        </div>
      ))}
    </div>
  );
}

// ── overview ─────────────────────────────────────────────────────────────────

function Overview({ doc }: { doc: Doc }) {
  const { live, paper, replay, planner } = doc;
  const tr = doc.tracking;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Tile label="Live net" value={m(live?.net)} sub={live ? `${live.sessions} sessions · ${pct(live.hit)} won` : "never traded live"} className={tone(live?.net)} />
        <Tile label="Live last 20" value={m(live?.last20)} sub={live ? `last 30 days ${m(live.last30d)}` : undefined} className={tone(live?.last20)} />
        <Tile label="Live max drawdown" value={m(live?.max_dd)} sub={live ? `now ${m(live.current_dd)}` : undefined} className={live ? "text-loss" : ""} />
        <Tile label="Paper net" value={m(paper?.net)} sub={paper ? `${paper.sessions} sessions · ${pct(paper.hit)} won` : "no paper sessions"} className={tone(paper?.net)} />
        <Tile label="Replay per contract" value={m(replay?.net)} sub={replay ? `${replay.sessions} sessions since ${replay.first.slice(0, 4)}` : "not replayed"} className={tone(replay?.net)} />
        <Tile label="Replay Sharpe · t" value={replay ? `${x2(replay.sharpe)} · ${x2(replay.t_stat)}` : "–"} sub={replay ? `PF ${x2(replay.profit_factor)} · payoff ${x2(replay.payoff)}` : undefined} />
      </div>

      {doc.promotion && <PromotionCard g={doc.promotion} />}

      {planner && <PlannerCard p={planner} />}

      <Section title="Live, paper and replay side by side" sub="Each column is its own record. They are never summed: live and paper are VND as traded (live runs several contracts), replay is per contract.">
        <Compare doc={doc} />
      </Section>

      <div className="grid gap-4 xl:grid-cols-2">
        {live && (
          <Section title="Live equity" sub={`${live.first} → ${live.last} · net of fees`}>
            <EquityChart s={live} height={240} />
          </Section>
        )}
        {replay && (
          <Section title="Replay equity, per contract" sub={`${replay.first} → ${replay.last}`}>
            <EquityChart s={replay} height={240} />
          </Section>
        )}
        {!live && paper && (
          <Section title="Paper equity" sub={`${paper.first} → ${paper.last}`}>
            <EquityChart s={paper} height={240} />
          </Section>
        )}
      </div>

      {tr && (
        <Section title="Does live follow its replay?" sub={`From the first live session (${tr.from}).`}>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Tile label="Correlation, daily" value={x2(tr.r)} sub={`${tr.shared} shared sessions`} />
            <Tile label="Same sign" value={pct(tr.sign_agree)} sub="days live and replay agreed" />
            <Tile label="Effective contracts" value={x2(tr.effective_contracts)} sub={`live ÷ replay; now ${tr.current_contracts ?? "–"}`} />
            <Tile label="Skipped days" value={String(tr.skipped.sessions)} sub="replay traded, live did not" />
            <Tile label="Skipped days would have paid" value={m(tr.skipped.at_size)} sub="at the size live ran then" className={tone(tr.skipped.at_size)} />
          </div>
        </Section>
      )}
    </>
  );
}

function Progress({ label, have, need }: { label: string; have: number; need: number }) {
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{label}</span>
        <span className="tabular-nums">
          {have} / {need}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded bg-muted">
        <div className={cn("h-full", have >= need ? "bg-profit" : "bg-primary")} style={{ width: `${Math.min(100, (100 * have) / need)}%` }} />
      </div>
    </div>
  );
}

function PromotionCard({ g }: { g: Promotion }) {
  const n = g.numbers;
  const [open, setOpen] = useState(false);
  const tone_ = g.verdict === "PASS" ? "bg-profit text-white" : g.verdict === "FAIL" ? "bg-loss text-white" : "";
  return (
    <Section
      title="Promotion gate: paper against the replay"
      sub={`Does the code trade the rule the replay measured? Paper record since ${n.record_from ?? "–"}. ${
        g.generated_at ? `Checked ${g.generated_at.replace("T", " ").slice(0, 16)}.` : ""
      } A PASS is evidence for your decision to add it to the book, not the decision.`}
      right={<Badge className={cn("text-sm", tone_)} variant={g.verdict === "WAIT" ? "secondary" : "default"}>{g.verdict}</Badge>}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <Progress label="Paper sessions compared with the replay" have={n.compared} need={20} />
        <Progress label="Paper sessions with a trade" have={n.traded_sessions} need={10} />
      </div>
      <ul className="space-y-1 text-sm">
        {g.reasons.map((r) => (
          <li key={r} className="flex gap-2">
            <span className="text-muted-foreground">•</span>
            <span>{r}</span>
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Tile label="Tracking" value={x2(n.tracking)} sub="paper ÷ replay × size · floor 0.70" />
        <Tile label="Same sign" value={pct(n.sign_agree)} sub="floor 80%" />
        <Tile label="Correlation" value={x2(n.correlation)} />
        <Tile label="Missed sessions" value={String(n.missed.length)} sub={`of ${n.replay_traded_sessions} the replay traded`} />
        <Tile label="Extra sessions" value={String(n.extra.length)} sub="paper traded, replay did not" />
        <Tile label="Entry slippage" value={n.entry_slip_median_ticks == null ? "–" : `${n.entry_slip_median_ticks} t`} sub={`median, limit 2 · p90 ${n.entry_slip_p90_ticks ?? "–"}`} />
        <Tile label="Paper net" value={m(n.paper_net_vnd)} className={tone(n.paper_net_vnd)} />
        <Tile label="Replay says" value={m(n.expected_net_vnd)} sub="per contract × size" className={tone(n.expected_net_vnd)} />
      </div>
      {g.edge.last60 != null && (
        <p className="text-xs text-muted-foreground">
          Replay edge (what the planner will read once it is in the book): last 20 {m(g.edge.last20)}, last 60 {m(g.edge.last60)}, last 250{" "}
          {m(g.edge.last250)}, t {x2(g.edge.t250)} per contract.{" "}
          {g.edge.planner_recency_60_positive ? "The 60-session recency test is positive." : "The 60-session recency test is negative: the planner would not arm it today."}
        </p>
      )}
      {g.sessions.length > 0 && (
        <div>
          <button className="text-xs underline" onClick={() => setOpen(!open)}>
            {open ? "Hide sessions" : `Session by session (${g.sessions.length})`}
          </button>
          {open && (
            <div className="mt-2 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Session</TableHead>
                    <TableHead className="text-right">Paper</TableHead>
                    <TableHead className="text-right">Size</TableHead>
                    <TableHead className="text-right">Replay / ct</TableHead>
                    <TableHead className="text-right">Expected</TableHead>
                    <TableHead className="text-right">Gap</TableHead>
                    <TableHead className="text-right">Entry slip</TableHead>
                    <TableHead>Match</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {[...g.sessions].reverse().map((r) => (
                    <TableRow key={r.day}>
                      <TableCell className="tabular-nums">{r.day}</TableCell>
                      <TableCell className={cn("text-right tabular-nums", tone(r.paper))}>{full(r.paper)}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.size ?? "–"}</TableCell>
                      <TableCell className={cn("text-right tabular-nums", tone(r.replay_per_contract))}>{r.pending ? "tonight" : full(r.replay_per_contract)}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.pending ? "–" : full(r.expected)}</TableCell>
                      <TableCell className={cn("text-right tabular-nums", tone(r.gap))}>{r.pending ? "–" : full(r.gap)}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.entry_slip_ticks == null ? "–" : `${r.entry_slip_ticks} t`}</TableCell>
                      <TableCell className="text-xs">
                        {r.pending
                          ? "awaiting replay"
                          : r.paper_traded && r.replay_traded
                            ? r.direction_match === false ? "opposite side" : "both traded"
                            : r.replay_traded
                              ? "missed"
                              : r.paper_traded
                                ? "extra"
                                : "neither traded"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}

function PlannerCard({ p }: { p: NonNullable<Doc["planner"]> }) {
  if (!p.in_plan)
    return (
      <Section title={`Planner, ${p.day}`} sub={`${p.environment} plan`}>
        <p className="text-sm text-muted-foreground">Not in today&apos;s {p.environment} plan: neither funded nor considered for arming.</p>
      </Section>
    );
  return (
    <Section title={`Planner, ${p.day}`} sub={`${p.environment} plan · edge floor over the last ${p.window_sessions ?? "–"} sessions`}>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        <Tile label="Armed" value={p.armed ? "Yes" : "No"} className={p.armed ? "text-profit" : "text-loss"} sub={p.refused ? `refused: ${p.refused}` : p.stood_down ? "stood down by operator" : undefined} />
        <Tile label="Contracts" value={p.contracts == null ? "–" : String(p.contracts)} sub={p.weight_pct != null ? `weight ${p.weight_pct}%` : undefined} />
        <Tile
          label="Session loss cap"
          value={m(p.session_stop_vnd, false)}
          sub={
            p.session_stop_vnd && p.contracts
              ? `${Math.round(p.session_stop_vnd / (p.contracts * 100_000))} pts/contract · flattens once`
              : undefined
          }
        />
        <Tile label="Edge lower bound" value={m(p.ev_lcb_vnd)} sub="per session, replay" className={tone(p.ev_lcb_vnd)} />
        <Tile label="Recent replay P&L" value={m(p.recent_pnl_vnd)} sub={`last ${p.window_sessions ?? "–"} sessions`} className={tone(p.recent_pnl_vnd)} />
        <Tile label="Operator" value={p.operator?.held ? "Held" : p.stood_down ? "Stood down" : "–"} sub={p.operator?.held ?? p.operator?.gate_says} />
      </div>
    </Section>
  );
}

function Compare({ doc }: { doc: Doc }) {
  const cols = SOURCES.map((s) => ({ ...s, v: doc[s.key] as Series | null })).filter((c) => c.v);
  if (!cols.length) return <p className="text-sm text-muted-foreground">No live, paper or replay record.</p>;
  const rows: [string, (s: Series) => string, ((s: Series) => N)?][] = [
    ["Net", (s) => full(s.net), (s) => s.net],
    ["Sessions traded", (s) => String(s.sessions)],
    ["From → to", (s) => `${s.first} → ${s.last}`],
    ["Sessions won", (s) => pct(s.hit, 1)],
    ["Profit factor", (s) => x2(s.profit_factor)],
    ["Average session", (s) => full(s.avg), (s) => s.avg],
    ["Average win / loss", (s) => `${m(s.avg_win)} / ${m(s.avg_loss)}`],
    ["Payoff (win ÷ loss)", (s) => x2(s.payoff)],
    ["Best session", (s) => `${m(s.best.pnl)} (${s.best.day})`, (s) => s.best.pnl],
    ["Worst session", (s) => `${m(s.worst.pnl)} (${s.worst.day})`, (s) => s.worst.pnl],
    ["Sharpe (annualised)", (s) => x2(s.sharpe)],
    ["Sortino", (s) => x2(s.sortino)],
    ["t-statistic", (s) => x2(s.t_stat)],
    ["Max drawdown", (s) => m(s.max_dd), (s) => s.max_dd],
    ["Current drawdown", (s) => m(s.current_dd), (s) => s.current_dd],
    ["Longest under water", (s) => `${s.longest_underwater} sessions`],
    ["Recovery factor", (s) => x2(s.recovery_factor)],
    ["Longest win / loss run", (s) => `${s.streaks.max_wins} / ${s.streaks.max_losses}`],
    ["Last 20 sessions", (s) => m(s.last20), (s) => s.last20],
    ["Last 60 sessions", (s) => m(s.last60), (s) => s.last60],
    ["Last 30 days", (s) => m(s.last30d), (s) => s.last30d],
  ];
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead />
            {cols.map((c) => (
              <TableHead key={c.key} className="text-right" title={c.note}>
                {c.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(([label, f, t]) => (
            <TableRow key={label}>
              <TableCell className="whitespace-nowrap text-muted-foreground">{label}</TableCell>
              {cols.map((c) => (
                <TableCell key={c.key} className={cn("whitespace-nowrap text-right tabular-nums", t && tone(t(c.v!)))}>
                  {f(c.v!)}
                </TableCell>
              ))}
            </TableRow>
          ))}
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

function EquityChart({ s, height = 300 }: { s: Series; height?: number }) {
  const t = useVizTokens();
  const option = useMemo<EChartsOption | null>(() => {
    if (!t) return null;
    const x = s.curve.map((c) => c[0]);
    const zoom = x.length > 160;
    return {
      tooltip: { trigger: "axis", ...tooltipCommon(t), valueFormatter: (v) => full(Number(v)) },
      axisPointer: { link: [{ xAxisIndex: "all" }] },
      grid: [
        { left: 56, right: 12, top: 10, height: zoom ? "52%" : "60%" },
        { left: 56, right: 12, top: zoom ? "68%" : "76%", height: zoom ? "14%" : "18%" },
      ],
      xAxis: [
        { type: "category", data: x, gridIndex: 0, ...axisCommon(t), axisLabel: { show: false } },
        { type: "category", data: x, gridIndex: 1, ...axisCommon(t) },
      ],
      yAxis: [
        { type: "value", gridIndex: 0, scale: true, ...axisCommon(t), axisLabel: { color: t.inkMuted, fontSize: 10, formatter: (v: number) => m(v, false) } },
        { type: "value", gridIndex: 1, ...axisCommon(t), axisLabel: { color: t.inkMuted, fontSize: 10, formatter: (v: number) => m(v, false) } },
      ],
      dataZoom: zoom
        ? [
            { type: "inside", xAxisIndex: [0, 1] },
            { type: "slider", xAxisIndex: [0, 1], height: 14, bottom: 4, textStyle: { color: t.inkMuted } },
          ]
        : undefined,
      series: [
        {
          name: "Cumulative",
          type: "line",
          data: s.curve.map((c) => c[1]),
          showSymbol: false,
          lineStyle: { color: t.brand, width: 1.6 },
          areaStyle: { color: t.brand, opacity: 0.08 },
        },
        {
          name: "Drawdown",
          type: "line",
          xAxisIndex: 1,
          yAxisIndex: 1,
          data: s.curve.map((c) => c[2]),
          showSymbol: false,
          lineStyle: { color: t.loss, width: 1 },
          areaStyle: { color: t.loss, opacity: 0.25 },
        },
      ],
    };
  }, [s, t]);
  if (!option) return <div style={{ height }} />;
  return <EChart option={option} height={height} />;
}

function Bars({
  labels,
  values,
  height = 200,
  hint,
  rotate = 0,
}: {
  labels: string[];
  values: number[];
  height?: number;
  hint?: (i: number) => string;
  rotate?: number;
}) {
  const t = useVizTokens();
  const option = useMemo<EChartsOption | null>(() => {
    if (!t) return null;
    const zoom = labels.length > 200;
    return {
      tooltip: {
        trigger: "axis",
        ...tooltipCommon(t),
        formatter: (ps: unknown) => {
          const p = (ps as { dataIndex: number; name: string; value: number }[])[0];
          if (!p) return "";
          return `${p.name}<br/><b>${full(p.value)}</b>${hint ? `<br/>${hint(p.dataIndex)}` : ""}`;
        },
      },
      grid: { left: 52, right: 10, top: 10, bottom: zoom ? 44 : rotate ? 48 : 24 },
      xAxis: { type: "category", data: labels, ...axisCommon(t), axisLabel: { color: t.inkMuted, fontSize: 10, rotate } },
      yAxis: { type: "value", ...axisCommon(t), axisLabel: { color: t.inkMuted, fontSize: 10, formatter: (v: number) => m(v, false) } },
      dataZoom: zoom
        ? [
            { type: "inside", start: 70, end: 100 },
            { type: "slider", height: 14, bottom: 4, start: 70, end: 100, textStyle: { color: t.inkMuted } },
          ]
        : undefined,
      series: [
        {
          type: "bar",
          data: values.map((v) => ({ value: v, itemStyle: { color: v >= 0 ? t.profit : t.loss } })),
          barMaxWidth: 28,
        },
      ],
    };
  }, [labels, values, t, hint, rotate]);
  if (!option) return <div style={{ height }} />;
  return <EChart option={option} height={height} />;
}

function CountBars({ labels, counts, height = 180 }: { labels: string[]; counts: number[]; height?: number }) {
  const t = useVizTokens();
  const option = useMemo<EChartsOption | null>(() => {
    if (!t) return null;
    return {
      tooltip: { trigger: "axis", ...tooltipCommon(t) },
      grid: { left: 40, right: 10, top: 10, bottom: 40 },
      xAxis: { type: "category", data: labels, ...axisCommon(t), axisLabel: { color: t.inkMuted, fontSize: 9, rotate: 40 } },
      yAxis: { type: "value", ...axisCommon(t) },
      series: [
        {
          type: "bar",
          data: labels.map((l, i) => ({ value: counts[i], itemStyle: { color: l.startsWith("−") ? t.loss : t.profit, opacity: 0.8 } })),
        },
      ],
    };
  }, [labels, counts, t]);
  if (!option) return <div style={{ height }} />;
  return <EChart option={option} height={height} />;
}

// ── performance ──────────────────────────────────────────────────────────────

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function firstSource(doc: Doc): SourceKey {
  return (SOURCES.find((s) => doc[s.key])?.key ?? "replay") as SourceKey;
}

function Performance({ doc }: { doc: Doc }) {
  const [src, setSrc] = useState<SourceKey>(firstSource(doc));
  const s = doc[src] as Series | null;
  const meta = SOURCES.find((x) => x.key === src)!;
  const selector = (
    <Seg value={src} onChange={setSrc} options={SOURCES.map((x) => ({ key: x.key, label: x.label, disabled: !doc[x.key] }))} />
  );
  if (!s)
    return (
      <Section title="Performance" right={selector}>
        <p className="text-sm text-muted-foreground">No {meta.label.toLowerCase()} record.</p>
      </Section>
    );
  const unflat = src === "live" ? doc.unflat.live : src === "paper" ? doc.unflat.paper : [];
  return (
    <>
      <Section title={`${meta.label} equity and drawdown`} sub={`${meta.note} · ${s.first} → ${s.last} · ${s.sessions} sessions traded`} right={selector}>
        <EquityChart s={s} height={340} />
        {unflat.length > 0 && (
          <p className="text-xs text-amber-600">
            {unflat.length} session(s) whose fills do not net flat are left out: {unflat.slice(-8).join(", ")}
            {unflat.length > 8 ? " …" : ""}
          </p>
        )}
      </Section>

      <div className="grid gap-4 xl:grid-cols-3">
        <Section title="Returns">
          <Stat label="Net" value={full(s.net)} className={tone(s.net)} />
          <Stat label="Average session" value={full(s.avg)} className={tone(s.avg)} />
          <Stat label="Session standard deviation" value={m(s.sd, false)} />
          <Stat label="Best session" value={`${full(s.best.pnl)} · ${s.best.day}`} className="text-profit" />
          <Stat label="Worst session" value={`${full(s.worst.pnl)} · ${s.worst.day}`} className="text-loss" />
          <Stat label="Last 20 sessions" value={full(s.last20)} className={tone(s.last20)} />
          <Stat label="Last 60 sessions" value={full(s.last60)} className={tone(s.last60)} />
          <Stat label="Last 30 days" value={full(s.last30d)} className={tone(s.last30d)} />
        </Section>
        <Section title="Quality">
          <Stat label="Sessions won" value={pct(s.hit, 1)} />
          <Stat label="Profit factor" value={x2(s.profit_factor)} />
          <Stat label="Average win" value={full(s.avg_win)} className="text-profit" />
          <Stat label="Average loss" value={full(s.avg_loss)} className="text-loss" />
          <Stat label="Payoff (win ÷ loss)" value={x2(s.payoff)} />
          <Stat label="Sharpe, annualised" value={x2(s.sharpe)} title="mean ÷ sd of traded sessions × √252; needs 20 sessions" />
          <Stat label="Sortino" value={x2(s.sortino)} />
          <Stat label="t-statistic of the mean" value={x2(s.t_stat)} title="mean ÷ sd × √n; above 2 is unlikely to be luck" />
          <Stat label="Skew" value={x2(s.skew)} />
        </Section>
        <Section title="Risk">
          <Stat label="Max drawdown" value={full(s.max_dd)} className="text-loss" />
          <Stat label="Max drawdown period" value={s.max_dd_from ? `${s.max_dd_from} → ${s.max_dd_to}` : "–"} />
          <Stat label="Current drawdown" value={full(s.current_dd)} className={tone(s.current_dd)} />
          <Stat label="Longest under water" value={`${s.longest_underwater} sessions`} />
          <Stat label="Recovery factor" value={x2(s.recovery_factor)} title="net ÷ |max drawdown|" />
          <Stat label="Longest winning run" value={`${s.streaks.max_wins} sessions`} />
          <Stat label="Longest losing run" value={`${s.streaks.max_losses} sessions`} />
          <Stat label="Current run" value={s.streaks.current > 0 ? `${s.streaks.current} won` : s.streaks.current < 0 ? `${-s.streaks.current} lost` : "–"} className={tone(s.streaks.current)} />
        </Section>
      </div>

      {s.rolling20.length > 0 && (
        <Section title="Rolling 20-session P&L" sub="The sum of the last 20 traded sessions at each point. The planner's recency test reads a window like this one.">
          <Bars labels={s.rolling20.map((r) => r[0])} values={s.rolling20.map((r) => r[1])} height={220} />
          <RollingSummary r={s.rolling20} />
        </Section>
      )}

      <Section title="Monthly P&L" sub="Each cell is one calendar month's net. Colour scales to the largest month.">
        <MonthlyHeatmap monthly={s.monthly} />
      </Section>

      <div className="grid gap-4 xl:grid-cols-2">
        {Object.keys(s.yearly).length > 1 && (
          <Section title="By year">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Year</TableHead>
                    <TableHead className="text-right">Net</TableHead>
                    <TableHead className="text-right">Sessions</TableHead>
                    <TableHead className="text-right">Won</TableHead>
                    <TableHead className="text-right">Worst</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {Object.entries(s.yearly).map(([y, v]) => (
                    <TableRow key={y}>
                      <TableCell>{y}</TableCell>
                      <TableCell className={cn("text-right tabular-nums", tone(v.net))}>{full(v.net)}</TableCell>
                      <TableCell className="text-right tabular-nums">{v.sessions}</TableCell>
                      <TableCell className="text-right tabular-nums">{pct(v.hit)}</TableCell>
                      <TableCell className="text-right tabular-nums text-loss">{m(v.worst)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Section>
        )}
        <Section title="By weekday">
          <Bars
            labels={Object.keys(s.weekday)}
            values={Object.values(s.weekday).map((v) => v.net)}
            hint={(i) => {
              const v = Object.values(s.weekday)[i]!;
              return `${v.sessions} sessions · ${pct(v.hit)} won`;
            }}
          />
          <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
            {Object.entries(s.weekday).map(([k, v]) => (
              <span key={k}>
                {k}: {v.sessions} · {pct(v.hit)} won
              </span>
            ))}
          </div>
        </Section>
        {s.histogram.length > 0 && (
          <Section title="Distribution of session P&L" sub="Sessions per bucket, 2nd to 98th percentile (tails folded into the end buckets).">
            <CountBars labels={s.histogram.map((h) => m((h.lo + h.hi) / 2))} counts={s.histogram.map((h) => h.n)} />
          </Section>
        )}
      </div>
    </>
  );
}

function RollingSummary({ r }: { r: [string, number][] }) {
  const neg = r.filter((x) => x[1] < 0).length;
  const sorted = [...r.map((x) => x[1])].sort((a, b) => a - b);
  const p5 = sorted[Math.floor(0.05 * (sorted.length - 1))];
  return (
    <p className="text-xs text-muted-foreground">
      Negative in {neg} of {r.length} windows ({pct(neg / r.length)}). 5th percentile {m(p5)}, worst {m(sorted[0])}, best{" "}
      {m(sorted[sorted.length - 1])}. A negative 20-session window is {neg / r.length > 0.15 ? "a normal part" : "a rare part"} of this record.
    </p>
  );
}

function MonthlyHeatmap({ monthly }: { monthly: Record<string, number> }) {
  const years = Array.from(new Set(Object.keys(monthly).map((k) => k.slice(0, 4)))).sort().reverse();
  const max = Math.max(1, ...Object.values(monthly).map((v) => Math.abs(v)));
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-separate border-spacing-0.5 text-xs">
        <thead>
          <tr>
            <th className="text-left font-normal text-muted-foreground">Year</th>
            {MONTHS.map((mo) => (
              <th key={mo} className="font-normal text-muted-foreground">
                {mo}
              </th>
            ))}
            <th className="text-right font-normal text-muted-foreground">Year</th>
          </tr>
        </thead>
        <tbody>
          {years.map((y) => {
            const total = MONTHS.reduce((acc, _, i) => acc + (monthly[`${y}-${String(i + 1).padStart(2, "0")}`] ?? 0), 0);
            return (
              <tr key={y}>
                <td className="pr-2 text-muted-foreground">{y}</td>
                {MONTHS.map((mo, i) => {
                  const v = monthly[`${y}-${String(i + 1).padStart(2, "0")}`];
                  const a = v == null ? 0 : 0.12 + 0.68 * Math.min(1, Math.abs(v) / max);
                  return (
                    <td
                      key={mo}
                      title={v == null ? `${mo} ${y}: no sessions` : `${mo} ${y}: ${full(v)}`}
                      className="h-7 rounded text-center tabular-nums"
                      style={{
                        background: v == null ? "transparent" : v >= 0 ? `rgba(12,163,12,${a})` : `rgba(208,59,59,${a})`,
                      }}
                    >
                      {v == null ? "" : m(v)}
                    </td>
                  );
                })}
                <td className={cn("pl-2 text-right font-medium tabular-nums", tone(total))}>{m(total)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ── trades ───────────────────────────────────────────────────────────────────

function BucketTable({ title, b, keyLabel }: { title: string; b: Record<string, Bucket>; keyLabel: string }) {
  return (
    <div className="space-y-1">
      <div className="text-xs font-medium text-muted-foreground">{title}</div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{keyLabel}</TableHead>
            <TableHead className="text-right">Trades</TableHead>
            <TableHead className="text-right">Won</TableHead>
            <TableHead className="text-right">Average</TableHead>
            <TableHead className="text-right">Net</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {Object.entries(b).map(([k, v]) => (
            <TableRow key={k}>
              <TableCell className="whitespace-nowrap">{k}</TableCell>
              <TableCell className="text-right tabular-nums">{v.n}</TableCell>
              <TableCell className="text-right tabular-nums">{pct(v.hit)}</TableCell>
              <TableCell className={cn("text-right tabular-nums", tone(v.avg))}>{m(v.avg)}</TableCell>
              <TableCell className={cn("text-right tabular-nums", tone(v.net))}>{m(v.net)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Trades({ doc }: { doc: Doc }) {
  const [win, setWin] = useState<"all" | "250">("all");
  const r = win === "all" ? doc.trades.replay : doc.trades.replay_250;
  const l = doc.trades.live;
  return (
    <>
      {l && (
        <Section title="Live round trips" sub={`Flat-to-flat cycles from the account's venue fills, net of fees · ${l.trades} trips`}>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
            <Tile label="Net" value={m(l.net)} className={tone(l.net)} />
            <Tile label="Fees paid" value={m(l.fees, false)} />
            <Tile label="Won" value={pct(l.hit)} />
            <Tile label="Expectancy" value={m(l.expectancy)} sub="per trip" className={tone(l.expectancy)} />
            <Tile label="Average win / loss" value={`${m(l.avg_win)} / ${m(l.avg_loss)}`} sub={`payoff ${x2(l.payoff)}`} />
            <Tile label="Average points" value={x2(l.avg_points)} sub="index points captured" className={tone(l.avg_points)} />
            <Tile label="Average size" value={`${x2(l.contracts_avg)} ct`} />
            <Tile label="Holding time" value={l.hold_minutes ? `${Math.round(l.hold_minutes.median)} min` : "–"} sub="median" />
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            <BucketTable title="By direction" b={l.direction} keyLabel="Side" />
            <BucketTable title="By entry time (ICT, 30-minute buckets)" b={l.entry_time} keyLabel="Entry" />
          </div>
          <TripTable trips={doc.trades.live_recent} />
        </Section>
      )}
      {r ? (
        <Section
          title="Replay trades, per contract"
          sub={`${r.trades} round trips, ${r.from} → ${r.to}, net of fees`}
          right={<Seg value={win} onChange={setWin} options={[{ key: "all", label: "All history" }, { key: "250", label: "Last 250 sessions", disabled: !doc.trades.replay_250 }]} />}
        >
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
            <Tile label="Net" value={m(r.net)} className={tone(r.net)} />
            <Tile label="Won" value={pct(r.hit, 1)} />
            <Tile label="Expectancy" value={m(r.expectancy)} sub="per trade" className={tone(r.expectancy)} />
            <Tile label="Average win / loss" value={`${m(r.avg_win)} / ${m(r.avg_loss)}`} sub={`payoff ${x2(r.payoff)}`} />
            <Tile label="Largest win" value={m(r.largest_win)} className="text-profit" />
            <Tile label="Largest loss" value={m(r.largest_loss)} className="text-loss" />
            <Tile label="Trades per session" value={x2(r.per_session)} />
            <Tile label="Holding time" value={r.hold_minutes.median == null ? "–" : `${Math.round(r.hold_minutes.median)} min`} sub={`mean ${r.hold_minutes.mean ?? "–"} · p90 ${r.hold_minutes.p90 ?? "–"}`} />
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            <div className="space-y-1">
              <div className="text-xs font-medium text-muted-foreground">Net by entry time (ICT)</div>
              <Bars
                labels={Object.keys(r.entry_time)}
                values={Object.values(r.entry_time).map((v) => v.net)}
                hint={(i) => {
                  const v = Object.values(r.entry_time)[i]!;
                  return `${v.n} trades · ${pct(v.hit)} won · avg ${m(v.avg)}`;
                }}
              />
            </div>
            <div className="space-y-4">
              <BucketTable title="By direction" b={r.direction} keyLabel="Side" />
              <BucketTable title="By exit reason" b={r.exit_reason} keyLabel="Exit" />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Longest winning run {r.streaks.max_wins} trades, longest losing run {r.streaks.max_losses}.
          </p>
        </Section>
      ) : (
        <Section title="Replay trades">
          <p className="text-sm text-muted-foreground">This strategy is not in the nightly replay.</p>
        </Section>
      )}
    </>
  );
}

function TripTable({ trips }: { trips: Trip[] }) {
  const [all, setAll] = useState(false);
  if (!trips.length) return null;
  const shown = all ? trips : trips.slice(0, 15);
  return (
    <div className="space-y-1">
      <div className="text-xs font-medium text-muted-foreground">Recent live round trips (times ICT)</div>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Opened</TableHead>
              <TableHead>Closed</TableHead>
              <TableHead>Side</TableHead>
              <TableHead className="text-right">Contracts</TableHead>
              <TableHead className="text-right">Entry</TableHead>
              <TableHead className="text-right">Exit</TableHead>
              <TableHead className="text-right">Points</TableHead>
              <TableHead className="text-right">Fees</TableHead>
              <TableHead className="text-right">Net</TableHead>
              <TableHead className="text-right">Held</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((t) => (
              <TableRow key={t.opened}>
                <TableCell className="whitespace-nowrap tabular-nums">{ictTime(t.opened)}</TableCell>
                <TableCell className="whitespace-nowrap tabular-nums">{t.closed.slice(11, 16)}</TableCell>
                <TableCell className={t.direction === "long" ? "text-profit" : "text-loss"}>{t.direction}</TableCell>
                <TableCell className="text-right tabular-nums">{t.contracts}</TableCell>
                <TableCell className="text-right tabular-nums">{t.entry.toFixed(1)}</TableCell>
                <TableCell className="text-right tabular-nums">{t.exit.toFixed(1)}</TableCell>
                <TableCell className={cn("text-right tabular-nums", tone(t.points))}>{t.points.toFixed(1)}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{m(t.fees, false)}</TableCell>
                <TableCell className={cn("text-right font-medium tabular-nums", tone(t.net))}>{full(t.net)}</TableCell>
                <TableCell className="text-right tabular-nums">{t.hold_minutes == null ? "–" : `${Math.round(t.hold_minutes)}m`}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {trips.length > 15 && (
        <button className="text-xs underline" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${trips.length}`}
        </button>
      )}
    </div>
  );
}

// ── live vs replay ───────────────────────────────────────────────────────────

function Tracking({ doc }: { doc: Doc }) {
  const tr = doc.tracking!;
  const t = useVizTokens();
  const scatter = useMemo<EChartsOption | null>(() => {
    if (!t || !tr.pairs.length) return null;
    return {
      tooltip: {
        ...tooltipCommon(t),
        formatter: (p: unknown) => {
          const d = (p as { data: [number, number, string] }).data;
          return `${d[2]}<br/>replay ${full(d[0])} / contract<br/>live ${full(d[1])}`;
        },
      },
      grid: { left: 60, right: 16, top: 16, bottom: 40 },
      xAxis: { type: "value", name: "replay, per contract", nameLocation: "middle", nameGap: 26, nameTextStyle: { color: t.inkMuted, fontSize: 10 }, ...axisCommon(t), axisLabel: { color: t.inkMuted, fontSize: 10, formatter: (v: number) => m(v, false) } },
      yAxis: { type: "value", name: "live", nameTextStyle: { color: t.inkMuted, fontSize: 10 }, ...axisCommon(t), axisLabel: { color: t.inkMuted, fontSize: 10, formatter: (v: number) => m(v, false) } },
      series: [
        {
          type: "scatter",
          symbolSize: 8,
          data: tr.pairs.map((p) => [p[2], p[1], p[0]]),
          itemStyle: { color: t.brand, opacity: 0.75 },
          markLine: { silent: true, symbol: "none", lineStyle: { color: t.baseline, type: "dashed" }, data: [{ xAxis: 0 }, { yAxis: 0 }] },
        },
      ],
    };
  }, [t, tr]);
  const cum = useMemo<EChartsOption | null>(() => {
    if (!t || !tr.pairs.length) return null;
    let a = 0,
      b = 0;
    const live = tr.pairs.map((p) => (a += p[1]));
    const rep = tr.pairs.map((p) => (b += p[2]));
    return {
      tooltip: { trigger: "axis", ...tooltipCommon(t), valueFormatter: (v) => full(Number(v)) },
      legend: { top: 0, textStyle: { color: t.inkMuted, fontSize: 11 } },
      grid: { left: 60, right: 60, top: 28, bottom: 28 },
      xAxis: { type: "category", data: tr.pairs.map((p) => p[0]), ...axisCommon(t) },
      yAxis: [
        { type: "value", name: "live", ...axisCommon(t), axisLabel: { color: t.inkMuted, fontSize: 10, formatter: (v: number) => m(v, false) } },
        { type: "value", name: "replay / ct", ...axisCommon(t), splitLine: { show: false }, axisLabel: { color: t.inkMuted, fontSize: 10, formatter: (v: number) => m(v, false) } },
      ],
      series: [
        { name: "Live (as traded)", type: "line", data: live, showSymbol: false, lineStyle: { color: t.brand, width: 2 } },
        { name: "Replay (per contract)", type: "line", yAxisIndex: 1, data: rep, showSymbol: false, lineStyle: { color: t.series[1] ?? t.inkMuted, width: 1.5, type: "dashed" } },
      ],
    };
  }, [t, tr]);
  return (
    <>
      <Section title="Live against its own replay" sub={`Sessions both traded since ${tr.from}. The replay is per contract, so a close match means the same direction and similar shape, not the same VND.`}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
          <Tile label="Shared sessions" value={String(tr.shared)} sub={`of ${tr.replay_sessions} replay sessions`} />
          <Tile label="Correlation" value={x2(tr.r)} />
          <Tile label="Same sign" value={pct(tr.sign_agree)} />
          <Tile label="Live on shared days" value={m(tr.live_on_shared)} className={tone(tr.live_on_shared)} />
          <Tile label="Replay on shared days" value={m(tr.replay_on_shared_per_contract)} sub="per contract" className={tone(tr.replay_on_shared_per_contract)} />
          <Tile label="Effective contracts" value={x2(tr.effective_contracts)} sub={`running ${tr.current_contracts ?? "–"} now`} />
          <Tile label="Skipped sessions" value={String(tr.skipped.sessions)} sub={`${m(tr.skipped.replay_per_contract)} per contract`} />
          <Tile label="Skipped, at the size then" value={m(tr.skipped.at_size)} className={tone(tr.skipped.at_size)} />
        </div>
        <div className="grid gap-4 xl:grid-cols-2">
          {scatter && <EChart option={scatter} height={300} />}
          {cum && <EChart option={cum} height={300} />}
        </div>
      </Section>
      <div className="grid gap-4 xl:grid-cols-2">
        <Section title="Sessions live skipped" sub="The replay traded and live did not. Valued at the contracts live ran on its last trip before the day.">
          {tr.skipped.days.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Session</TableHead>
                  <TableHead className="text-right">Replay / contract</TableHead>
                  <TableHead className="text-right">Contracts then</TableHead>
                  <TableHead className="text-right">Would have paid</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...tr.skipped.days].reverse().map(([d, v, c]) => (
                  <TableRow key={d}>
                    <TableCell className="tabular-nums">{d}</TableCell>
                    <TableCell className={cn("text-right tabular-nums", tone(v))}>{full(v)}</TableCell>
                    <TableCell className="text-right tabular-nums">{c ?? "–"}</TableCell>
                    <TableCell className={cn("text-right tabular-nums", tone(c == null ? null : v * c))}>{c == null ? "–" : full(v * c)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">None: live traded every session its replay did.</p>
          )}
        </Section>
        <Section title="Sessions only live traded" sub="Live traded and the replay did not: a fill the rule would not have made.">
          {tr.live_only.sessions ? (
            <p className="text-sm">
              {tr.live_only.sessions} session(s), {full(tr.live_only.live)} VND: {tr.live_only.days.join(", ")}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">None.</p>
          )}
        </Section>
      </div>
    </>
  );
}

// ── correlation & market ─────────────────────────────────────────────────────

function rCell(r: N) {
  if (r == null) return <span className="text-muted-foreground">–</span>;
  const a = Math.min(1, Math.abs(r));
  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      <span className="inline-block h-1.5 w-12 overflow-hidden rounded bg-muted">
        <span className="block h-full rounded" style={{ width: `${a * 100}%`, background: r >= 0 ? "var(--brand)" : "var(--loss)" }} />
      </span>
      <span className="w-10 text-right tabular-nums">{r.toFixed(2)}</span>
    </span>
  );
}

function StrategyLink({ name, ids, keep }: { name: string; ids: Record<string, string>; keep: string }) {
  const id = ids[name];
  return id ? (
    <Link className="hover:underline" href={`/playbooks/${encodeURIComponent(id)}${keep}`}>
      {name}
    </Link>
  ) : (
    <span>{name}</span>
  );
}

function Correlation({ doc, ids, keep }: { doc: Doc; ids: Record<string, string>; keep: string }) {
  const [showAll, setShowAll] = useState(false);
  const rows = doc.correlation.replay;
  const shown = showAll ? rows : rows.slice(0, 15);
  return (
    <>
      <Section
        title="Correlation with every other replayed strategy"
        sub="Daily P&L per contract in the replay. All = every session since 2018 (0 on a session a strategy did not trade); Shared = only sessions both traded. Mismatches counts shared sessions where the P&L differs by more than 1 VND."
      >
        {rows.length ? (
          <>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Strategy</TableHead>
                    <TableHead className="text-right">All</TableHead>
                    <TableHead className="text-right">Last 250</TableHead>
                    <TableHead className="text-right">Last 60</TableHead>
                    <TableHead className="text-right">Shared</TableHead>
                    <TableHead className="text-right">Shared sessions</TableHead>
                    <TableHead className="text-right">Mismatches</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((c) => (
                    <TableRow key={c.strategy}>
                      <TableCell className="whitespace-nowrap">
                        <StrategyLink name={c.strategy} ids={ids} keep={keep} />
                      </TableCell>
                      <TableCell className="text-right">{rCell(c.r_all)}</TableCell>
                      <TableCell className="text-right">{rCell(c.r_250)}</TableCell>
                      <TableCell className="text-right">{rCell(c.r_60)}</TableCell>
                      <TableCell className="text-right">{rCell(c.r_shared)}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.shared}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.mismatches ?? "–"}</TableCell>
                      <TableCell>
                        {c.kind === "identical" && <Badge variant="outline" className="border-amber-500 text-amber-600">identical</Badge>}
                        {c.kind === "near" && <Badge variant="outline" className="border-amber-500/60 text-amber-600">near-duplicate</Badge>}
                        {!c.kind && c.r_all != null && Math.abs(c.r_all) < 0.1 && <Badge variant="secondary">independent</Badge>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {rows.length > 15 && (
              <button className="text-xs underline" onClick={() => setShowAll(!showAll)}>
                {showAll ? "Show the 15 most correlated" : `Show all ${rows.length}`}
              </button>
            )}
            {doc.identity.consistency?.r_book != null && (
              <p className="text-xs text-muted-foreground">Correlation with the funded live book (the sum of its sleeves): {doc.identity.consistency.r_book.toFixed(2)}.</p>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Not in the nightly replay, so no replay correlation.</p>
        )}
      </Section>

      {(doc.correlation.live.length > 0 || doc.correlation.paper.length > 0) && (
        <div className="grid gap-4 xl:grid-cols-2">
          {(["live", "paper"] as const).map((k) =>
            doc.correlation[k].length ? (
              <Section key={k} title={`Correlation, ${k} sessions`} sub="Only sessions both traded, at least 10.">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Strategy</TableHead>
                      <TableHead className="text-right">r</TableHead>
                      <TableHead className="text-right">Shared</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {doc.correlation[k].map((c) => (
                      <TableRow key={c.strategy}>
                        <TableCell>
                          <StrategyLink name={c.strategy} ids={ids} keep={keep} />
                        </TableCell>
                        <TableCell className="text-right">{rCell(c.r)}</TableCell>
                        <TableCell className="text-right tabular-nums">{c.shared}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Section>
            ) : null,
          )}
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        {(["replay", "live"] as const).map((k) => {
          const mk = doc.market[k];
          return mk ? (
            <Section
              key={k}
              title={`Market days, ${k}`}
              sub={`The VN30 index's close-to-close move that session. Flat = within ±${pct(mk.flat_band, 1)}; big = beyond ±1.5%. Correlation with the move: ${x2(mk.r)} over ${mk.sessions} sessions.`}
            >
              <BucketTable title="By index move" b={mk.by_move} keyLabel="Index day" />
              {Object.keys(mk.by_big_move).length > 0 && <BucketTable title="Big moves" b={mk.by_big_move} keyLabel="Index day" />}
            </Section>
          ) : null;
        })}
      </div>
    </>
  );
}

// ── rule & evidence ──────────────────────────────────────────────────────────

function RuleEvidence({ playbook, doc }: { playbook: Playbook; doc: Doc | null }) {
  const id = doc?.identity;
  const rules = id?.rules?.length ? id.rules : playbook.rules;
  const k = id?.consistency;
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Section title="How it trades">
        {rules.length ? (
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            {rules.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-muted-foreground">No rules written.</p>
        )}
      </Section>
      <div className="space-y-4">
        {id?.risk && Object.keys(id.risk).length > 0 && (
          <Section title="In the book">
            <Stat label="Weight" value={id.risk.weight_pct != null ? `${id.risk.weight_pct}%` : "–"} />
            {(id.risk.overlays ?? []).map((o, i) => (
              <Stat key={i} label={`Overlay ${i + 1}`} value={Object.entries(o).map(([a, b]) => `${a}: ${String(b)}`).join(" · ")} />
            ))}
          </Section>
        )}
        {id?.frozen && (
          <Section title="Frozen evidence" sub={`${id.frozen.id} · frozen ${id.frozen.frozen}`}>
            {Object.entries(id.frozen.in_sample ?? {}).map(([a, b]) => (
              <Stat key={a} label={a.replace(/_/g, " ")} value={String(b)} />
            ))}
            {id.frozen.pass && <Stat label="Pass rule" value={id.frozen.pass} />}
            {id.frozen.reject && <Stat label="Reject rule" value={id.frozen.reject} />}
            {id.forward && (
              <div className="space-y-1 pt-1">
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Forward test</span>
                  <span>
                    {id.forward.trades} of {id.forward.min} trades
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded bg-muted">
                  <div className="h-full bg-primary" style={{ width: `${Math.min(100, (100 * id.forward.trades) / Math.max(1, id.forward.min))}%` }} />
                </div>
              </div>
            )}
            <p className="text-xs text-muted-foreground">Spec: {id.frozen.spec}</p>
          </Section>
        )}
        {k && (
          <Section title="Replay consistency" sub="The board's mechanical bar: both recent windows positive, t ≥ 2 over the last 250 sessions, 60% of the last 12 traded months positive.">
            <Stat label="Verdict" value={k.consistent ? "Consistent" : "Not consistent"} className={k.consistent ? "text-profit" : "text-loss"} />
            <Stat label="Last 250 sessions" value={full(k.last250)} className={tone(k.last250)} />
            <Stat label="Last 60 sessions" value={full(k.last60)} className={tone(k.last60)} />
            <Stat label="t, last 250" value={x2(k.t250)} />
            <Stat label="Months positive (last 12 traded)" value={pct(k.months_positive)} />
            {!k.consistent && k.why_not.length > 0 && <p className="text-xs text-muted-foreground">Why not: {k.why_not.join("; ")}.</p>}
          </Section>
        )}
        {doc && (
          <Section title="Basis and notes">
            {Object.entries(doc.basis).map(([a, b]) => (
              <Stat key={a} label={a} value={b} />
            ))}
            {doc.notes.map((n) => (
              <p key={n} className="text-xs text-muted-foreground">
                {n}
              </p>
            ))}
          </Section>
        )}
      </div>
    </div>
  );
}

// ── the journal's own record ────────────────────────────────────────────────

function JournalRecord({ playbookId, keep, compact = false }: { playbookId: string; keep: string; compact?: boolean }) {
  const params = useSearchParams();
  const q = new URLSearchParams({ playbookId, view: "list" });
  const acc = params.get("accounts");
  if (acc) q.set("accounts", acc);
  const { data, error } = useApi<{ trades: JournalTrade[]; metrics: JournalMetrics }>(`/api/trades?${q}`);
  const { data: accts } = useApi<{ accounts: { id: string; name: string }[] }>("/api/accounts?summary=1");
  const accountName = useMemo(() => Object.fromEntries((accts?.accounts ?? []).map((a) => [a.id, a.name])), [accts]);
  const [all, setAll] = useState(false);
  if (error) return <p className="text-sm text-muted-foreground">Journal trades unavailable ({error}).</p>;
  if (!data) return <p className="text-sm text-muted-foreground">Loading journal trades…</p>;
  const mt = data.metrics;
  const closed = data.trades.filter((t) => t.closedAt).sort((a, b) => String(b.closedAt).localeCompare(String(a.closedAt)));
  const shown = all ? closed : closed.slice(0, compact ? 10 : 30);
  const tradesLink = `/trades?playbookId=${encodeURIComponent(playbookId)}${acc ? `&accounts=${encodeURIComponent(acc)}` : ""}`;
  return (
    <Section
      title="Journal record"
      sub={`The journal's own trade P&L for this playbook${acc ? " in the selected accounts" : " across all accounts"} — before fees on FinCAS accounts, and live, paper and replay accounts mixed unless you filter.`}
      right={
        <Link href={tradesLink} className="inline-flex items-center gap-1 text-xs underline">
          Open in Trades <ExternalLink className="h-3 w-3" />
        </Link>
      }
    >
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Tile label="Closed trades" value={String(mt.closedTrades)} sub={`${mt.tradingDays} days`} />
        <Tile label="Net" value={m(mt.netPnl)} className={tone(mt.netPnl)} />
        <Tile label="Won" value={pct(mt.winRate)} sub={`days ${pct(mt.dayWinRate)}`} />
        <Tile label="Profit factor" value={x2(mt.profitFactor)} />
        <Tile label="Expectancy" value={m(mt.expectancy)} className={tone(mt.expectancy)} />
        <Tile label="Avg win / loss" value={`${m(mt.avgWin)} / ${m(mt.avgLoss)}`} />
        <Tile label="Max drawdown" value={m(-Math.abs(mt.maxDrawdown))} className="text-loss" />
        <Tile label="Streaks" value={`${mt.maxWinStreak} / ${mt.maxLossStreak}`} sub="longest win / loss" />
      </div>
      {closed.length > 0 && (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Closed (ICT)</TableHead>
                <TableHead>Account</TableHead>
                <TableHead>Side</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Net</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((t) => (
                <TableRow key={t.key}>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    <Link className="hover:underline" href={`/trades/${encodeURIComponent(t.key)}${keep}`}>
                      {ictStamp(String(t.closedAt))}
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{accountName[t.accountId ?? ""] ?? ""}</TableCell>
                  <TableCell className={t.direction?.toLowerCase().startsWith("l") ? "text-profit" : "text-loss"}>{t.direction}</TableCell>
                  <TableCell className="text-right tabular-nums">{t.quantity}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", tone(t.netPnl))}>{full(t.netPnl)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {closed.length > shown.length && (
            <button className="mt-1 text-xs underline" onClick={() => setAll(true)}>
              Show all {closed.length}
            </button>
          )}
        </div>
      )}
    </Section>
  );
}
