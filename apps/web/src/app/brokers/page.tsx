"use client";

/**
 * LOCAL PATCH (FinCAS): the firm's broker accounts, in place of "Prop firms".
 *
 * FinCAS trades no prop-firm challenge; it trades live broker accounts (DNSE / Entrade today,
 * more brokers later). The numbers come from `/brokers.json`, which FinCAS writes from the
 * reconciler's own venue files every two minutes in session (workers/firm_desk/broker_board)
 * -- the page never asks a broker anything, so it is exactly as fresh as the reconciler's
 * last write and says so. Equity includes deposits and withdrawals; realised P&L does not.
 *
 * Tabs (2026-12-08): one per declared account (A, B) and a Total. The total is computed by
 * FinCAS (libs/journalexport/brokers.py), never here: live accounts only, an account with no
 * record is named as missing rather than counted as zero, and a field is summed only when every
 * included account's record is for the same day.
 */
import { Suspense } from "react";
import { FilterBar } from "@/components/filter-bar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";

interface Day {
  day: string;
  equity: number | null;
  realized: number;
  deals: number;
}
interface Account {
  venue: string;
  broker: string;
  market: string;
  currency: string;
  as_of: string;
  age_minutes: number | null;
  day: string;
  equity: number | null;
  cash: number | null;
  buying_power: number | null;
  positions: Record<string, unknown>[];
  orders: {
    count: number;
    filled: number;
    rejected: number;
    items: { ticker?: string; side?: string; qty?: number; filled?: number; average_price?: number | null; status?: string; ts?: string; reject_reason?: string }[];
  };
  deals: { symbol?: string; side?: string; closed_quantity?: number; open_quantity?: number; cost_price?: number; market_price?: number; net_profit?: number | null; state?: string; opened_at?: string }[];
  realized_today: number;
  history: Day[];
  detail: Detail | null;
}
interface Detail {
  fetched_at: string;
  nav_gap?: number;
  deals_source?: string;
  balance: Record<string, number | string | null>;
  loan_packages: Record<string, number | string | null>[];
  risk_config: Record<string, number | string | boolean | null>;
  deals: {
    deal_id?: string;
    symbol?: string;
    side?: string;
    open_quantity?: number;
    closed_quantity?: number;
    average_cost_price?: number | null;
    break_even_price?: number | null;
    market_price?: number | null;
    net_profit?: number | null;
    margin_status?: string | null;
    state?: string;
    created_at?: string;
  }[];
  deal_stats: {
    closed: number;
    won: number;
    lost: number;
    net: number;
    avg: number | null;
    avg_win: number | null;
    avg_loss: number | null;
    best: number | null;
    worst: number | null;
    by_month: { month: string; deals: number; net: number; won: number }[];
  };
}
interface Tab {
  id: string;
  label: string;
  venue: string;
  book: string;
  status: "ok" | "no_data";
  reason: string;
}
interface Total {
  basis: string;
  included: string[];
  missing: { id: string; label: string; reason: string }[];
  excluded: { venue: string; reason: string }[];
  equity: number | null;
  realized_today: number | null;
  day: string | null;
  notes: string[];
  history: Day[];
}
interface Doc {
  generated_at: string;
  source: string;
  accounts: Account[];
  tabs?: Tab[];
  total?: Total;
}

const money = (v: number | null | undefined, signed = false) =>
  v == null
    ? "–"
    : `${signed && v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const tone = (v: number | null | undefined) =>
  v == null || v === 0 ? "" : v > 0 ? "text-profit" : "text-loss";
const ict = (iso?: string) =>
  iso ? new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Ho_Chi_Minh", hour12: false }) : "–";

export default function BrokersPage() {
  return (
    <Suspense>
      <Brokers />
    </Suspense>
  );
}

function Brokers() {
  const { data, error } = useApi<Doc>("/brokers.json");
  return (
    <div>
      <FilterBar title="Brokers" />
      <div className="space-y-4 p-4">
        <p className="text-xs text-muted-foreground">
          {data
            ? `Read from the reconciler's own records — no broker is queried from here. Refreshed ${data.generated_at}.`
            : error
              ? `No broker data yet (${error}).`
              : "Loading…"}
        </p>
        {data && !data.tabs && data.accounts.length === 0 && (
          <p className="py-16 text-center text-sm text-muted-foreground">
            No broker account has written a venue record yet.
          </p>
        )}
        {data && !data.tabs && data.accounts.map((a) => <AccountCard key={a.venue} account={a} />)}
        {data?.tabs && <AccountTabs doc={data} tabs={data.tabs} />}
      </div>
    </div>
  );
}

function AccountTabs({ doc, tabs }: { doc: Doc; tabs: Tab[] }) {
  const byVenue = new Map(doc.accounts.map((a) => [a.venue, a]));
  return (
    <Tabs defaultValue={tabs[0]?.id ?? "total"}>
      <TabsList>
        {tabs.map((t) => (
          <TabsTrigger key={t.id} value={t.id}>
            {t.label}
            {t.status !== "ok" && <span className="ml-1 text-xs text-muted-foreground">· no data</span>}
          </TabsTrigger>
        ))}
        {doc.total && <TabsTrigger value="total">Total</TabsTrigger>}
      </TabsList>
      {tabs.map((t) => {
        const a = byVenue.get(t.venue);
        return (
          <TabsContent key={t.id} value={t.id} className="space-y-2">
            {t.book && (
              <p className="text-xs text-muted-foreground">
                {t.venue} · {t.book}
              </p>
            )}
            {t.status === "ok" && a ? (
              <AccountCard account={a} />
            ) : (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base font-semibold text-foreground">{t.label} — no data</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground">{t.reason}</p>
                </CardContent>
              </Card>
            )}
          </TabsContent>
        );
      })}
      {doc.total && (
        <TabsContent value="total">
          <TotalCard total={doc.total} />
        </TabsContent>
      )}
    </Tabs>
  );
}

function TotalCard({ total: t }: { total: Total }) {
  return (
    <Card>
      <CardHeader className="space-y-1">
        <CardTitle className="text-base font-semibold text-foreground">Total — live accounts</CardTitle>
        <p className="text-xs text-muted-foreground">
          {t.basis} · included: {t.included.length ? t.included.join(", ") : "none"}
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {t.missing.length > 0 && (
          <p className="rounded-md bg-amber-500/15 px-2 py-1 text-xs text-amber-700 dark:text-amber-300">
            Not in the total (no data, not zero): {t.missing.map((m) => m.label).join(", ")}.
          </p>
        )}
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
          <Tile label="Equity (sum)" value={money(t.equity)} sub="VND · includes deposits" />
          <Tile
            label={`Realised ${t.day ?? ""}`}
            value={money(t.realized_today, true)}
            className={tone(t.realized_today)}
          />
          <Tile label="Accounts summed" value={String(t.included.length)} sub={t.excluded.length ? `${t.excluded.length} excluded` : ""} />
        </div>
        {t.notes.length > 0 && (
          <ul className="list-disc pl-5 text-xs text-muted-foreground">
            {t.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        )}
        <History days={t.history} currency="VND" />
      </CardContent>
    </Card>
  );
}

function Tile({ label, value, sub, className }: { label: string; value: string; sub?: string; className?: string }) {
  return (
    <div className="rounded-lg border bg-muted/30 p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("mt-1 text-xl font-semibold tabular-nums", className)}>{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

function AccountCard({ account: a }: { account: Account }) {
  const stale = a.age_minutes != null && a.age_minutes > 30;
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 space-y-0">
        <div className="space-y-1">
          <CardTitle className="text-base font-semibold text-foreground">{a.broker}</CardTitle>
          <p className="text-xs text-muted-foreground">
            {a.market} · {a.venue} · {a.currency}
          </p>
        </div>
        <Badge variant={stale ? "secondary" : "outline"} className="tabular-nums">
          as of {ict(a.as_of)} ICT
          {a.age_minutes != null ? ` · ${a.age_minutes < 120 ? `${a.age_minutes} min` : `${Math.round(a.age_minutes / 60)} h`} ago` : ""}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
          <Tile label="Equity" value={money(a.equity)} sub={a.currency} />
          <Tile label="Cash" value={money(a.cash)} />
          <Tile label="Buying power" value={money(a.buying_power)} />
          <Tile
            label={`Realised ${a.day}`}
            value={money(a.realized_today, true)}
            className={tone(a.realized_today)}
            sub={`${a.deals.length} deal(s)`}
          />
          <Tile
            label="Open positions"
            value={String(a.positions.length)}
            sub={`${a.orders.filled} filled · ${a.orders.rejected} rejected of ${a.orders.count} orders`}
          />
        </div>

        <History days={a.history} currency={a.currency} />

        {a.detail ? (
          <DetailSection detail={a.detail} currency={a.currency} />
        ) : (
          <p className="text-xs text-muted-foreground">
            Balance sheet, loan package and deal history appear after the first off-session read
            (15:10 and 20:00 on weekdays).
          </p>
        )}

        {a.positions.length > 0 && (
          <div>
            <h3 className="mb-1 text-sm font-medium">Open positions</h3>
            <pre className="overflow-x-auto rounded-md bg-muted p-2 text-xs">
              {JSON.stringify(a.positions, null, 1)}
            </pre>
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <h3 className="mb-1 text-sm font-medium">Deals {a.day}</h3>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Symbol</TableHead>
                  <TableHead>Side</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Cost</TableHead>
                  <TableHead className="text-right">Net profit</TableHead>
                  <TableHead>State</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {a.deals.map((d, i) => (
                  <TableRow key={i}>
                    <TableCell>{d.symbol}</TableCell>
                    <TableCell>{d.side}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {(d.closed_quantity ?? 0) + (d.open_quantity ?? 0)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{d.cost_price?.toFixed(2) ?? "–"}</TableCell>
                    <TableCell className={cn("text-right tabular-nums", tone(d.net_profit))}>
                      {money(d.net_profit, true)}
                    </TableCell>
                    <TableCell>{d.state}</TableCell>
                  </TableRow>
                ))}
                {a.deals.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-muted-foreground">
                      No deal
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          <div>
            <h3 className="mb-1 text-sm font-medium">Orders {a.day}</h3>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  <TableHead>Side</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Avg price</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {a.orders.items.map((o, i) => (
                  <TableRow key={i}>
                    <TableCell className="tabular-nums">{ict(o.ts).slice(12, 20)}</TableCell>
                    <TableCell>{o.side}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {o.filled ?? 0}/{o.qty ?? 0}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{o.average_price?.toFixed(2) ?? "–"}</TableCell>
                    <TableCell className={o.status === "rejected" ? "text-loss" : ""}>
                      {o.status}
                      {o.reject_reason ? ` · ${o.reject_reason}` : ""}
                    </TableCell>
                  </TableRow>
                ))}
                {a.orders.items.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-muted-foreground">
                      No order
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/** Equity (incl. deposits) as a line; each day's realised P&L as a bar under it. */
function History({ days, currency }: { days: Day[]; currency: string }) {
  const pts = days.filter((d) => d.equity != null);
  if (pts.length < 2) return null;
  const W = 720,
    H = 140,
    B = 60,
    pad = 4;
  const eq = pts.map((d) => d.equity as number);
  const lo = Math.min(...eq),
    hi = Math.max(...eq);
  const x = (i: number) => pad + (i * (W - 2 * pad)) / (pts.length - 1);
  const y = (v: number) => pad + (H - 2 * pad) * (1 - (v - lo) / (hi - lo || 1));
  const maxAbs = Math.max(1, ...pts.map((d) => Math.abs(d.realized)));
  const bw = Math.max(1, (W - 2 * pad) / pts.length - 1);
  const realizedSum = pts.reduce((s, d) => s + d.realized, 0);
  return (
    <div className="rounded-lg border p-3">
      <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">
          {pts[0]!.day} → {pts[pts.length - 1]!.day} · {pts.length} sessions
        </span>
        <span>
          equity line includes deposits and withdrawals · realised over the window{" "}
          <span className={cn("tabular-nums", tone(realizedSum))}>
            {money(realizedSum, true)} {currency}
          </span>
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H + B}`} className="mt-2 h-auto w-full" role="img" aria-label="Equity and daily realised P&L">
        <polyline
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          className="text-primary"
          points={pts.map((d, i) => `${x(i)},${y(d.equity as number)}`).join(" ")}
        />
        <line x1={pad} x2={W - pad} y1={H + B / 2} y2={H + B / 2} className="stroke-border" />
        {pts.map((d, i) => {
          const h = ((B / 2 - 2) * Math.abs(d.realized)) / maxAbs;
          return (
            <rect
              key={d.day}
              x={x(i) - bw / 2}
              y={d.realized >= 0 ? H + B / 2 - h : H + B / 2}
              width={bw}
              height={h}
              className={d.realized >= 0 ? "fill-profit" : "fill-loss"}
            >
              <title>{`${d.day}: equity ${money(d.equity)}, realised ${money(d.realized, true)}`}</title>
            </rect>
          );
        })}
      </svg>
      <div className="flex justify-between text-xs tabular-nums text-muted-foreground">
        <span>equity {money(lo)} – {money(hi)}</span>
        <span>bars: realised P&amp;L per day</span>
      </div>
    </div>
  );
}

/** What the broker API adds, read off-session (workers/firm_desk/broker_detail). */
function DetailSection({ detail: d, currency }: { detail: Detail; currency: string }) {
  const b = d.balance;
  const n = (k: string) => (typeof b[k] === "number" ? (b[k] as number) : null);
  const s = d.deal_stats;
  const pkg = d.loan_packages[0];
  const r = d.risk_config;
  const pctOf = (v: unknown) => (typeof v === "number" ? `${+(v * (v < 1 ? 100 : 1)).toFixed(3)}%` : "–");
  return (
    <div className="space-y-4 rounded-lg border p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">Account (from Entrade)</h3>
        <span className="text-xs text-muted-foreground">
          read {ict(d.fetched_at)} ICT · off-session, read-only
        </span>
      </div>
      {d.nav_gap != null && Math.abs(d.nav_gap) >= 1 && (
        <p className="rounded-md bg-amber-500/15 px-2 py-1 text-xs text-amber-700 dark:text-amber-300">
          Entrade's derivative NAV is {money(Math.abs(d.nav_gap))} {d.nav_gap > 0 ? "below" : "above"} the account
          equity above. Most likely cash outside the derivative sub-account (for example a deposit not yet moved
          into it). Check on Entrade before relying on either number.
        </p>
      )}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Tile label="NAV" value={money(n("nav"))} sub={`excl. estimated profit ${money(n("nav_exclude_estimated_profit"))}`} />
        <Tile label="Total cash" value={money(n("total_cash"))} sub={`available ${money(n("available_cash"))}`} />
        <Tile label="Margin in use" value={money(n("total_secure"))} sub={`deals ${money(n("deal_secure"))} · orders ${money(n("order_secure"))}`} />
        <Tile label="Withdrawable" value={money(n("max_withdraw"))} sub={`purchasing power ${money(n("purchasing_power"))}`} />
        <Tile label="Starting cash" value={money(n("init_cash"))} />
        <Tile label="Receivable" value={money(n("receivable"))} />
        <Tile label="Overnight hold margin" value={money(n("hold_overnight_secure"))} />
        <Tile label="Debt" value={money(n("remain_debt"))} className={tone(-(n("remain_debt") ?? 0))} />
      </div>

      <div className="flex flex-wrap gap-1 text-xs">
        {pkg && !("error" in pkg) && (
          <>
            <Badge variant="outline">package {String(pkg.name ?? pkg.package_id ?? "–")}</Badge>
            <Badge variant="outline">interest {pctOf(pkg.interest_rate)}</Badge>
            <Badge variant="outline">trading fee {pctOf(pkg.trading_fee_rate)}</Badge>
            {pkg.closed_position_fee != null && <Badge variant="outline">closing fee {money(pkg.closed_position_fee as number)}</Badge>}
          </>
        )}
        {r && !("error" in r) && (
          <>
            <Badge variant="outline">auto cut-loss {pctOf(r.cut_loss_rate)} (max {pctOf(r.max_cut_loss_rate)})</Badge>
            <Badge variant="outline">trailing {r.trailing_enabled ? "on" : "off"}</Badge>
            <Badge variant="outline">default take-profit {r.default_take_profit_enabled ? pctOf(r.default_take_profit_rate) : "off"}</Badge>
          </>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
        <Tile label={`Last ${s.closed} closed deals`} value={money(s.net, true)} className={tone(s.net)} sub={currency} />
        <Tile label="Won / lost" value={`${s.won} / ${s.lost}`} sub={s.closed ? `${Math.round((100 * s.won) / s.closed)}% won` : ""} />
        <Tile label="Avg deal" value={money(s.avg, true)} className={tone(s.avg)} />
        <Tile label="Avg win / loss" value={`${money(s.avg_win, true)}`} sub={`loss ${money(s.avg_loss, true)}`} />
        <Tile label="Best" value={money(s.best, true)} className={tone(s.best)} />
        <Tile label="Worst" value={money(s.worst, true)} className={tone(s.worst)} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div>
          <h4 className="mb-1 text-xs font-medium text-muted-foreground">By month</h4>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead className="text-right">Deals</TableHead>
                <TableHead className="text-right">Won</TableHead>
                <TableHead className="text-right">Net</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...s.by_month].reverse().map((m) => (
                <TableRow key={m.month}>
                  <TableCell className="tabular-nums">{m.month}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.deals}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.won}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", tone(m.net))}>{money(m.net, true)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <div className="lg:col-span-2">
          <h4 className="mb-1 text-xs font-medium text-muted-foreground">
            Deal history (latest {Math.min(50, d.deals.length)}){d.deals_source ? ` · from ${d.deals_source}` : ""}
          </h4>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Opened</TableHead>
                <TableHead>Symbol</TableHead>
                <TableHead>Side</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Avg cost</TableHead>
                <TableHead className="text-right">Break-even</TableHead>
                <TableHead className="text-right">Net profit</TableHead>
                <TableHead>State</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {d.deals.slice(0, 50).map((x, i) => (
                <TableRow key={x.deal_id ?? i}>
                  <TableCell className="whitespace-nowrap tabular-nums">{ict(x.created_at).slice(0, 17)}</TableCell>
                  <TableCell>{x.symbol}</TableCell>
                  <TableCell>{x.side}</TableCell>
                  <TableCell className="text-right tabular-nums">{(x.closed_quantity ?? 0) + (x.open_quantity ?? 0)}</TableCell>
                  <TableCell className="text-right tabular-nums">{x.average_cost_price?.toFixed(2) ?? "–"}</TableCell>
                  <TableCell className="text-right tabular-nums">{x.break_even_price?.toFixed(2) ?? "–"}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", tone(x.net_profit))}>{money(x.net_profit, true)}</TableCell>
                  <TableCell>{x.state}{x.margin_status ? ` · ${x.margin_status}` : ""}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}
