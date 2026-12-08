"use client";

/**
 * LOCAL PATCH (FinCAS): the VN stock desk's book — open positions, unrealised and realised P&L, pending orders.
 *
 * The journal only knows fills, so the desk (vn30f-desk, `invest book --publish`, desk/equity/book_page.py) computes
 * the open book from its own ledger and publishes `/stocks.json` beside the app. This page lays it out and computes
 * nothing but sums for display. Paper account, no account identifiers.
 */
import { Suspense } from "react";
import { FilterBar } from "@/components/filter-bar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";

type N = number | null | undefined;
interface Position {
  symbol: string; qty: number; sellable: number; avg_cost: number; price: number; price_src: string; value: number;
  weight: number; unrealised: number; unrealised_pct: number; cost_basis: number; since: string;
  review_line?: N; trim_at?: N; fair_value?: N;
}
interface Order { id: number; created: string; symbol: string; side: string; qty: number; type: string; limit_px: N }
interface Doc {
  book: string; as_of: string; currency: string; start_capital: number; nav: number; cash: number;
  market_value: number; exposure: number; unrealised: number; realised: number; return: number;
  benchmark: string; benchmark_return: N; positions: Position[]; pending_orders: Order[];
  realised_by_symbol: Record<string, number>;
}

const vnd = (x: N) => (x === null || x === undefined ? "–" : Math.round(x).toLocaleString("en-US"));
const px = (x: N) => (x === null || x === undefined ? "–" : x.toLocaleString("en-US", { maximumFractionDigits: 1 }));
const pct = (x: N, d = 1) => (x === null || x === undefined ? "–" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(d)}%`);
const tone = (x: N) => (x === null || x === undefined || x === 0 ? "" : x > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400");

export default function StocksPage() {
  return (
    <Suspense>
      <Stocks />
    </Suspense>
  );
}

function Stocks() {
  const { data, error } = useApi<Doc>("/stocks.json");
  return (
    <div>
      <FilterBar title="Stocks" />
      <div className="space-y-4 p-4">
        <p className="text-xs text-muted-foreground">
          {data
            ? `${data.book} · computed by the stock desk from its own ledger · as of ${data.as_of} · ${data.currency}`
            : error
              ? `No stock book published yet (${error}).`
              : "Loading…"}
        </p>
        {data && <Body d={data} />}
      </div>
    </div>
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

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-semibold text-foreground">{title}</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function Body({ d }: { d: Doc }) {
  const rel = d.benchmark_return === null || d.benchmark_return === undefined ? null : d.return - d.benchmark_return;
  const realised = Object.entries(d.realised_by_symbol || {});
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Tile label="NAV" value={vnd(d.nav)} sub={`start ${vnd(d.start_capital)}`} />
        <Tile label="Return" value={pct(d.return, 2)} className={tone(d.return)} sub={`${d.benchmark} ${pct(d.benchmark_return, 2)}`} />
        <Tile label={`vs ${d.benchmark}`} value={pct(rel, 2)} className={tone(rel)} />
        <Tile label="Cash" value={vnd(d.cash)} sub={`${pct(1 - d.exposure, 0)} of NAV`} />
        <Tile label="Stocks" value={vnd(d.market_value)} sub={`exposure ${pct(d.exposure, 0)}`} />
        <Tile label="Unrealised" value={vnd(d.unrealised)} className={tone(d.unrealised)} />
        <Tile label="Realised" value={vnd(d.realised)} className={tone(d.realised)} />
      </div>

      <Section title={`Open positions (${d.positions.length})`}>
        {d.positions.length === 0 ? (
          <p className="text-sm text-muted-foreground">No open positions.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Symbol</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Sellable</TableHead>
                  <TableHead className="text-right">Avg cost</TableHead>
                  <TableHead className="text-right">Price</TableHead>
                  <TableHead className="text-right">Value</TableHead>
                  <TableHead className="text-right">Weight</TableHead>
                  <TableHead className="text-right">Unrealised</TableHead>
                  <TableHead className="text-right">Review line</TableHead>
                  <TableHead className="text-right">Trim at</TableHead>
                  <TableHead className="text-right">Fair value</TableHead>
                  <TableHead>Since</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.positions.map((p) => (
                  <TableRow key={p.symbol}>
                    <TableCell className="font-medium">{p.symbol}</TableCell>
                    <TableCell className="text-right tabular-nums">{vnd(p.qty)}</TableCell>
                    <TableCell className="text-right tabular-nums">{vnd(p.sellable)}</TableCell>
                    <TableCell className="text-right tabular-nums">{px(p.avg_cost)}</TableCell>
                    <TableCell className="text-right tabular-nums" title={p.price_src}>{px(p.price)}</TableCell>
                    <TableCell className="text-right tabular-nums">{vnd(p.value)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pct(p.weight)}</TableCell>
                    <TableCell className={cn("text-right tabular-nums", tone(p.unrealised))}>
                      {vnd(p.unrealised)} <span className="text-xs">({pct(p.unrealised_pct)})</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{px(p.review_line)}</TableCell>
                    <TableCell className="text-right tabular-nums">{px(p.trim_at)}</TableCell>
                    <TableCell className="text-right tabular-nums">{px(p.fair_value)}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{p.since}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Section>

      <div className="grid gap-4 xl:grid-cols-2">
        <Section title={`Pending orders (${d.pending_orders.length})`}>
          {d.pending_orders.length === 0 ? (
            <p className="text-sm text-muted-foreground">None. Limit orders are day orders, settled after the close.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>#</TableHead>
                  <TableHead>Side</TableHead>
                  <TableHead>Symbol</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Limit</TableHead>
                  <TableHead>Placed (ICT)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.pending_orders.map((o) => (
                  <TableRow key={o.id}>
                    <TableCell className="tabular-nums">{o.id}</TableCell>
                    <TableCell className={o.side === "buy" ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}>{o.side}</TableCell>
                    <TableCell className="font-medium">{o.symbol}</TableCell>
                    <TableCell className="text-right tabular-nums">{vnd(o.qty)}</TableCell>
                    <TableCell className="text-right tabular-nums">{px(o.limit_px)}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {new Date(o.created).toLocaleString("en-GB", { timeZone: "Asia/Ho_Chi_Minh", hour12: false })}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Section>
        <Section title="Realised by symbol">
          {realised.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing realised yet.</p>
          ) : (
            <Table>
              <TableBody>
                {realised.map(([s, v]) => (
                  <TableRow key={s}>
                    <TableCell className="font-medium">{s}</TableCell>
                    <TableCell className={cn("text-right tabular-nums", tone(v))}>{vnd(v)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Section>
      </div>
      <p className="text-xs text-muted-foreground">
        Paper account. Fills also appear under Trades for the stock account; this page adds what the journal cannot know:
        open positions marked to the last price, and orders still working. Raw page: <a className="underline" href="/stocks.html">/stocks.html</a>.
      </p>
    </div>
  );
}
