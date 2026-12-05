"use client";

/**
 * LOCAL PATCH (FinCAS): the compare page's portfolio builder.
 *
 * Combines the selected strategies into one book over the page's record (replay, replay
 * forward, live or paper): per-strategy weight or contracts, the book's capital, netting in one
 * shared account or separate books, and sizing by contracts, by capital per contract (the
 * operator's rule, contracts = floor(capital / X)) or by fractional Kelly from each sleeve's own
 * record. The arithmetic is `@/lib/portfolio-builder` (tested); this file only draws it.
 *
 * It reads FinCAS's trade legs (`/api/fincas/strategy/<slug>.trades`) and writes nothing: every
 * control lives in the page URL. Every figure is an estimate over a past record — not a
 * forecast, and nothing in FinCAS reads it back.
 */
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { acquireJson } from "@/lib/api-request";
import {
  bootstrapDrawdown,
  byYear,
  combine,
  fixedContracts,
  kellyContracts,
  maxDrawdown,
  normaliseWeights,
  perContractDaily,
  stats,
  type CombineMode,
  type KellyResult,
  type Leg,
  type Stats,
} from "@/lib/portfolio-builder";
import { strategySlug } from "@/lib/strategy-slug";
import { cn } from "@/lib/utils";
import { Dot, full, LinesChart, m, pct, Section, Seg, tone, x2, type Line } from "./parts";

export type Src = "replay" | "replay_forward" | "live" | "paper";
type Sizing = "contracts" | "per_contract" | "kelly";

const LEG_FIELDS = ["date", "entry_min_utc", "exit_min_utc", "direction", "entry", "exit", "fees", "net", "contracts"];
interface LegsDoc {
  strategy: string;
  generated_at: string;
  fields: string[];
  replay_forward_since: string;
  replay: Leg[] | null;
  live: Leg[] | null;
  paper: Leg[] | null;
}

/** What each record means here; every figure on the panel carries this. */
const BASIS: Record<Src, { label: string; note: string }> = {
  replay: { label: "Replay estimate", note: "the nightly replay's round trips since 2018, net of the paper broker's fees" },
  replay_forward: { label: "Replay estimate", note: "the replay's round trips from the forward start on" },
  live: {
    label: "Live-record estimate",
    note: "live round trips rescaled to one contract, then to the sizes here: what live would have paid at these sizes, not what it did",
  },
  paper: { label: "Paper estimate", note: "desk paper round trips per contract, net of fees" },
};

const KELLY_FRACTIONS = [
  { key: "1", label: "Full" },
  { key: "0.5", label: "½" },
  { key: "0.25", label: "¼" },
  { key: "0.125", label: "⅛" },
];

// ── state in the URL ────────────────────────────────────────────────────────

export interface BuilderState {
  capital: string | null;
  comb: string | null;
  size: string | null;
  x: string | null;
  kf: string | null;
  kmax: string | null;
  w: string | null;
  n: string | null;
}
export const BUILDER_KEYS = ["capital", "comb", "size", "x", "kf", "kmax", "w", "n"] as const;

const num = (s: string | null | undefined): number | null => {
  if (s == null || s.trim() === "") return null;
  const v = Number(s.replace(/[,_\s]/g, ""));
  return Number.isFinite(v) ? v : null;
};
const list = (s: string | null, k: number, dflt: number): number[] => {
  const parts = (s ?? "").split(",");
  return Array.from({ length: k }, (_, i) => num(parts[i]) ?? dflt);
};

// ── data ─────────────────────────────────────────────────────────────────────

type LoadedLegs = { doc: LegsDoc | null; error: string | null };

function useLegs(names: string[]): Record<string, LoadedLegs> {
  const [legs, setLegs] = useState<Record<string, LoadedLegs>>({});
  const key = names.join("\u0000");
  useEffect(() => {
    const requests = names
      .filter((n) => !legs[n])
      .map((n) => {
        const r = acquireJson<LegsDoc>(`/api/fincas/strategy/${strategySlug(n)}.trades`);
        r.promise
          .then((doc) => {
            const known = Array.isArray(doc?.fields) && doc.fields.join() === LEG_FIELDS.join();
            setLegs((d) => ({ ...d, [n]: known ? { doc, error: null } : { doc: null, error: "unknown trade-leg format" } }));
          })
          .catch((e: unknown) => {
            if (e instanceof DOMException && e.name === "AbortError") return;
            setLegs((d) => ({ ...d, [n]: { doc: null, error: e instanceof Error ? e.message : "Network error" } }));
          });
        return r;
      });
    return () => requests.forEach((r) => r.release());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return legs;
}

// ── the builder ──────────────────────────────────────────────────────────────

export function PortfolioBuilder({
  strategies,
  src,
  state,
  onChange,
}: {
  strategies: { id: string; name: string; color: number }[];
  src: Src;
  state: BuilderState;
  onChange: (patch: Partial<BuilderState>) => void;
}) {
  const legs = useLegs(strategies.map((s) => s.name));
  const k = strategies.length;
  const basis = BASIS[src];

  // Sleeves with a record on this source (all of them until the legs arrive).
  const recorded = strategies.filter((s) => {
    const d = legs[s.name]?.doc;
    return !legs[s.name] || Boolean(d && d[src === "replay_forward" ? "replay" : src]);
  }).length;
  // Controls, with the operator's own defaults: 25M per contract, 8 contracts per sleeve at most,
  // and capital for 8 contracts per recorded sleeve at that rule.
  const capital = num(state.capital) ?? Math.max(1, recorded) * 8 * 25_000_000;
  const comb: CombineMode = state.comb === "sep" ? "separate" : "netting";
  const sizing: Sizing = state.size === "kelly" ? "kelly" : state.size === "n" ? "contracts" : "per_contract";
  const perContract = num(state.x) ?? 25_000_000;
  const kf = num(state.kf) ?? 0.25;
  const kmax = num(state.kmax) ?? 8;
  const weightsRaw = list(state.w, k, 1);
  const contractsRaw = list(state.n, k, 1);

  const setAt = (key: "w" | "n", arr: number[], i: number, v: string) => {
    const next = arr.map((x) => String(x));
    next[i] = v;
    onChange({ [key]: next.join(",") });
  };

  const loading = strategies.some((s) => !legs[s.name]);

  const model = useMemo(() => {
    if (loading) return null;
    const rows = strategies.map((s, i) => {
      const l = legs[s.name]!;
      const doc = l.doc;
      const own = doc ? doc[src === "replay_forward" ? "replay" : src] : null;
      const since = src === "replay_forward" ? doc?.replay_forward_since || undefined : undefined;
      const reason = l.error
        ? `no trade legs (${l.error})`
        : !own
          ? `no ${src === "replay_forward" ? "replay" : src} trades`
          : since && !own.some((x) => x[0] >= since)
            ? `no replay trades since ${since}`
            : null;
      return { ...s, i, legs: reason ? null : own!, since, reason };
    });
    const inBook = rows.filter((r) => r.legs);
    const weights = normaliseWeights(inBook.map((r) => weightsRaw[r.i]!));
    const sized = rows.map((r) => {
      const w = r.legs && weights ? weights[inBook.indexOf(r)]! : null;
      const sleeveCapital = w != null ? capital * w : null;
      const daily = r.legs ? perContractDaily(r.legs, r.since) : [];
      const kelly: KellyResult | null =
        r.legs && sleeveCapital != null ? kellyContracts(daily.map((d) => d[1]), sleeveCapital, sizing === "kelly" ? kf : 1, sizing === "kelly" ? kmax : Infinity) : null;
      let contracts: number | null = null;
      let why: string | null = r.reason;
      if (r.legs) {
        if (sizing === "contracts") {
          const v = contractsRaw[r.i]!;
          contracts = v >= 0 ? Math.floor(v) : null;
          if (contracts == null) why = "contracts must be 0 or more";
        } else if (sleeveCapital == null) {
          why = "weights must be positive";
        } else if (sizing === "per_contract") {
          contracts = fixedContracts(sleeveCapital, perContract);
          if (contracts == null) why = "capital per contract must be positive";
        } else {
          contracts = kelly?.contracts ?? null;
          if (contracts == null) why = kelly?.reason ?? "Kelly not computable";
        }
      }
      const ownDd = contracts != null ? maxDrawdown(daily.map((d) => d[1] * contracts!)) : null;
      return { ...r, w, sleeveCapital, kelly, contracts, why, ownDd, daily };
    });
    const live = sized.filter((r) => r.legs && r.contracts != null);
    const inputs = live.map((r) => ({ key: r.id, legs: r.legs!, contracts: r.contracts! }));
    const since = src === "replay_forward" ? live[0]?.since : undefined;
    const sessions = combine(inputs, since);
    const pick = (mode: CombineMode) => sessions.map((s) => [s.date, mode === "netting" ? s.netted : s.separate] as [string, number]);
    const daily = pick(comb);
    const other = pick(comb === "netting" ? "separate" : "netting");
    const st = stats(daily);
    const stOther = stats(other);
    const boot = bootstrapDrawdown(daily.map((d) => d[1]), 252, 2000, 1);
    const costs = sessions.reduce((a, s) => a + (comb === "netting" ? s.costsNetted : s.costsSeparate), 0);
    const costsSep = sessions.reduce((a, s) => a + s.costsSeparate, 0);
    const costsNet = sessions.reduce((a, s) => a + s.costsNetted, 0);
    const peak = sessions.reduce((a, s) => Math.max(a, comb === "netting" ? s.peakNet : s.peakGross), 0);
    const contrib: Record<string, number> = {};
    for (const s of sessions) for (const [key, v] of Object.entries(s.bySleeve)) contrib[key] = (contrib[key] ?? 0) + v;
    const total = live.reduce((a, r) => a + r.contracts!, 0);
    return { rows: sized, weightsOk: weights != null || inBook.length === 0, sessions, daily, st, stOther, boot, costs, costsSep, costsNet, peak, contrib, total, years: byYear(daily) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, legs, src, capital, comb, sizing, perContract, kf, kmax, state.w, state.n, strategies]);

  const capOk = capital > 0;
  const label = basis.label;

  return (
    <div className="space-y-4">
      <Section
        title="Portfolio builder"
        sub={`Combine the selected strategies into one book. ${label}: ${basis.note}. Contracts are held fixed over the whole record, with no compounding — every number below describes that record, not the future.`}
      >
        <div className="grid gap-x-6 gap-y-3 md:grid-cols-2 xl:grid-cols-4">
          <Field label="Capital, whole book (VND)">
            <Input
              inputMode="numeric"
              defaultValue={capital.toLocaleString("en-US")}
              key={`cap-${capital}`}
              onBlur={(e) => onChange({ capital: String(num(e.target.value) ?? "") })}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              className="h-8 tabular-nums"
              aria-label="Capital"
            />
          </Field>
          <Field label="How positions combine">
            <Seg
              value={comb}
              onChange={(v) => onChange({ comb: v === "separate" ? "sep" : "net" })}
              options={[
                { key: "netting", label: "Netting (one account)" },
                { key: "separate", label: "Separate books" },
              ]}
            />
          </Field>
          <Field label="Sizing">
            <Seg
              value={sizing}
              onChange={(v) => onChange({ size: v === "kelly" ? "kelly" : v === "contracts" ? "n" : "x" })}
              options={[
                { key: "per_contract", label: "Capital per contract" },
                { key: "kelly", label: "Kelly" },
                { key: "contracts", label: "Contracts" },
              ]}
            />
          </Field>
          {sizing === "per_contract" && (
            <Field label="Capital per contract (VND)" hint="contracts = floor(sleeve capital ÷ this)">
              <Input
                inputMode="numeric"
                defaultValue={perContract.toLocaleString("en-US")}
                key={`x-${state.x ?? ""}`}
                onBlur={(e) => onChange({ x: String(num(e.target.value) ?? "") })}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                className="h-8 tabular-nums"
                aria-label="Capital per contract"
              />
            </Field>
          )}
          {sizing === "kelly" && (
            <Field label="Kelly fraction · cap per sleeve" hint="capital × mean ÷ variance of one contract's session P&L">
              <div className="flex items-center gap-2">
                <Seg value={KELLY_FRACTIONS.some((f) => Number(f.key) === kf) ? String(kf) : ""} onChange={(v) => onChange({ kf: v })} options={KELLY_FRACTIONS} />
                <Input
                  inputMode="numeric"
                  defaultValue={String(kmax)}
                  key={`kmax-${state.kmax ?? ""}`}
                  onBlur={(e) => onChange({ kmax: String(num(e.target.value) ?? "") })}
                  onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                  className="h-8 w-16 tabular-nums"
                  aria-label="Most contracts per sleeve"
                  title="Most contracts per sleeve"
                />
              </div>
            </Field>
          )}
        </div>

        {!capOk && <Warn>Capital must be above zero.</Warn>}
        {model && !model.weightsOk && <Warn>Weights must be zero or more, and not all zero.</Warn>}
        {loading && <p className="text-sm text-muted-foreground">Loading trade records…</p>}

        {model && (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Strategy</TableHead>
                  <TableHead className="text-right">{sizing === "contracts" ? "Weight (unused)" : "Weight"}</TableHead>
                  <TableHead className="text-right">Sleeve capital</TableHead>
                  <TableHead className="text-right">Contracts</TableHead>
                  <TableHead className="text-right" title="Full Kelly contracts at this sleeve's capital: capital × mean ÷ variance">
                    Full Kelly
                  </TableHead>
                  <TableHead className="text-right" title="This size as a fraction of full Kelly">
                    × Kelly
                  </TableHead>
                  <TableHead className="text-right">Per contract / session</TableHead>
                  <TableHead className="text-right">Sessions</TableHead>
                  <TableHead className="text-right">Net in book</TableHead>
                  <TableHead className="text-right" title="The sleeve's own worst drawdown at this size">
                    Own max DD
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {model.rows.map((r) => (
                  <TableRow key={r.id} className={cn(!r.legs && "opacity-60")}>
                    <TableCell className="whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        <Dot i={r.color} />
                        {r.name}
                      </span>
                      {r.why && <div className="text-[11px] text-loss">{r.why}</div>}
                    </TableCell>
                    <TableCell className="text-right">
                      <Input
                        inputMode="decimal"
                        defaultValue={String(weightsRaw[r.i])}
                        key={`w-${r.i}-${state.w ?? ""}`}
                        disabled={sizing === "contracts" || !r.legs}
                        onBlur={(e) => setAt("w", weightsRaw, r.i, e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                        className="ml-auto h-7 w-16 text-right tabular-nums"
                        aria-label={`Weight of ${r.name}`}
                      />
                      {r.w != null && sizing !== "contracts" && <div className="text-[11px] text-muted-foreground">{pct(r.w, 1)}</div>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{sizing === "contracts" ? "–" : m(r.sleeveCapital, false)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {sizing === "contracts" ? (
                        <Input
                          inputMode="numeric"
                          defaultValue={String(contractsRaw[r.i])}
                          key={`n-${r.i}-${state.n ?? ""}`}
                          disabled={!r.legs}
                          onBlur={(e) => setAt("n", contractsRaw, r.i, e.target.value)}
                          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                          className="ml-auto h-7 w-16 text-right tabular-nums"
                          aria-label={`Contracts of ${r.name}`}
                        />
                      ) : (
                        <span className="font-semibold">{r.contracts ?? "–"}</span>
                      )}
                      {r.kelly?.capped && sizing === "kelly" && <div className="text-[11px] text-muted-foreground">capped</div>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{r.kelly?.full != null ? r.kelly.full.toFixed(1) : "–"}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {r.kelly?.full && r.contracts != null ? x2(r.contracts / r.kelly.full) : "–"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums" title={r.kelly?.variance != null ? `σ ${m(Math.sqrt(r.kelly.variance), false)}` : undefined}>
                      <span className={tone(r.kelly?.mean)}>{m(r.kelly?.mean)}</span>
                      {r.kelly?.variance != null && <span className="text-muted-foreground"> ± {m(Math.sqrt(r.kelly.variance), false)}</span>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{r.legs ? r.daily.length : "–"}</TableCell>
                    <TableCell className={cn("text-right tabular-nums", tone(model.contrib[r.id]))}>{r.contracts ? m(model.contrib[r.id] ?? 0) : "–"}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.ownDd != null && r.contracts ? m(r.ownDd) : "–"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="mt-2 text-xs text-muted-foreground">
              {model.total} contracts in all. Per contract / session: mean ± standard deviation of one contract&apos;s net over the sessions the
              sleeve traded — what Kelly is estimated from. Kelly treats each sleeve alone; overlapping sleeves (the ORB variants correlate 0.6–0.8)
              make the book&apos;s true Kelly smaller than the sum. &quot;Net in book&quot; is each sleeve&apos;s own trades at its size, before
              netting.
            </p>
          </div>
        )}
      </Section>

      {model && capOk && model.st && <Results model={model} capital={capital} comb={comb} label={label} strategies={strategies} />}
      {model && capOk && !model.st && !loading && (
        <Section title="The combined book">
          <p className="text-sm text-muted-foreground">No sessions: no sleeve in the book holds a contract on this record.</p>
        </Section>
      )}
    </div>
  );
}

// ── results ──────────────────────────────────────────────────────────────────

/** What the results panel draws: the combined book under the chosen mode, and the other mode beside it. */
interface Model {
  daily: [string, number][];
  st: Stats | null;
  stOther: Stats | null;
  boot: ReturnType<typeof bootstrapDrawdown>;
  costs: number;
  costsSep: number;
  costsNet: number;
  peak: number;
  total: number;
  years: ReturnType<typeof byYear>;
}

function Results({ model, capital, comb, label, strategies }: { model: Model; capital: number; comb: CombineMode; label: string; strategies: { color: number }[] }) {
  const st = model.st!;
  const other = model.stOther;
  const saved = model.costsSep - model.costsNet;
  const color = strategies.length; // the next series colour, so the book is never mistaken for one sleeve
  const equity: Line[] = [
    { name: comb === "netting" ? "Book, netted" : "Book, separate books", color, data: st.curve.map((p) => [p[0], p[1]]) },
    ...(other ? [{ name: comb === "netting" ? "Separate books" : "Netted", color, dashed: true, data: other.curve.map((p) => [p[0], p[1]] as [string, number]) }] : []),
  ];
  const dd: Line[] = [{ name: "Drawdown", color, data: st.curve.map((p) => [p[0], p[2]]) }];
  const ofCap = (v: number | null | undefined) => (v == null || !(capital > 0) ? "–" : pct(v / capital, 1));

  return (
    <>
      <Section title="The combined book" sub={`${label} over ${st.first} → ${st.last}. Percentages are of the book's capital, ${m(capital, false)}.`}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Tile label="Net" value={full(st.net)} sub={`${st.sessions} sessions`} toneOf={st.net} />
          <Tile
            label="Per year"
            value={m(st.perYear)}
            sub={st.perYear == null ? "needs 20 sessions" : `${ofCap(st.perYear)} of capital`}
            toneOf={st.perYear ?? 0}
          />
          <Tile label="Sharpe (252)" value={x2(st.sharpe)} sub={`t ${x2(st.tStat)} · won ${pct(st.hit, 0)}`} />
          <Tile
            label="Max drawdown"
            value={m(st.maxDd)}
            sub={`${ofCap(-st.maxDd)} · ${st.maxDdFrom ?? "–"} → ${st.maxDdTo ?? "–"}`}
            toneOf={st.maxDd < 0 ? -1 : 0}
          />
          <Tile
            label="Expected 1-year drawdown"
            value={model.boot ? m(model.boot.median) : "–"}
            sub={model.boot ? `${ofCap(-model.boot.median)} typical · 1 in 20: ${m(model.boot.p95)} (${ofCap(-model.boot.p95)})` : "needs 20 sessions"}
            toneOf={model.boot ? -1 : 0}
            title="The worst drawdown inside 252 sessions, resampling this record's sessions (2,000 paths, seeded). Median, and the 5% worst."
          />
          <Tile label="Worst session" value={m(st.worst.pnl)} sub={`${ofCap(-st.worst.pnl)} · ${st.worst.day}`} toneOf={st.worst.pnl} />
          <Tile label="Contracts" value={String(model.total)} sub={`peak ${comb === "netting" ? "net" : "gross"} open: ${model.peak}`} />
          <Tile
            label="Capital per open contract"
            value={model.peak ? m(capital / model.peak, false) : "–"}
            sub="capital ÷ the peak open position"
          />
          <Tile label="Costs paid" value={m(-model.costs)} sub={comb === "netting" ? `${m(saved, false)} saved by netting` : `netting would save ${m(saved, false)}`} />
          <Tile label="Longest under water" value={`${st.longestUnderwater}`} sub="sessions" />
          <Tile label="Current drawdown" value={m(st.currentDd)} sub={ofCap(-st.currentDd)} toneOf={st.currentDd < 0 ? -1 : 0} />
          <Tile
            label={comb === "netting" ? "Separate books, net" : "Netted, net"}
            value={other ? full(other.net) : "–"}
            sub={other ? `max DD ${m(other.maxDd)}` : ""}
          />
        </div>
        <div className="text-xs font-medium text-muted-foreground">Equity — {comb === "netting" ? "netted (solid) against separate books (dashed)" : "separate books (solid) against netted (dashed)"}</div>
        <LinesChart series={equity} height={320} />
        <div className="text-xs font-medium text-muted-foreground">Drawdown</div>
        <LinesChart series={dd} height={170} legend={false} area />
      </Section>

      <Section title="The book by year" sub={`${label}. Drawdown is the worst inside that year alone.`}>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Year</TableHead>
                <TableHead className="text-right">Net</TableHead>
                <TableHead className="text-right">Of capital</TableHead>
                <TableHead className="text-right">Sessions</TableHead>
                <TableHead className="text-right">Worst session</TableHead>
                <TableHead className="text-right">Max drawdown</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {model.years.map((y) => (
                <TableRow key={y.year}>
                  <TableCell className="text-muted-foreground">{y.year}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", tone(y.net))}>{m(y.net)}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", tone(y.net))}>{ofCap(y.net)}</TableCell>
                  <TableCell className="text-right tabular-nums">{y.sessions}</TableCell>
                  <TableCell className="text-right tabular-nums">{m(y.worst)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {m(y.maxDd)} <span className="text-muted-foreground">({ofCap(-y.maxDd)})</span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Section>
    </>
  );
}

// ── small parts ──────────────────────────────────────────────────────────────

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      {children}
      {hint && <div className="text-[11px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

function Tile({ label, value, sub, toneOf, title }: { label: string; value: string; sub?: string; toneOf?: number; title?: string }) {
  return (
    <div className="rounded-md border p-3" title={title}>
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={cn("mt-1 text-lg font-semibold tabular-nums", tone(toneOf))}>{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-muted-foreground">{sub}</div>}
    </div>
  );
}

function Warn({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-1.5 text-sm text-loss">
      <AlertTriangle className="h-4 w-4" />
      {children}
    </p>
  );
}
