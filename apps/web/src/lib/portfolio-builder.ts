/**
 * LOCAL PATCH (FinCAS): the arithmetic behind the compare page's portfolio builder.
 *
 * Input is FinCAS's trade legs (`public/strategy/<slug>.trades.json`, written by
 * `libs/journalexport/strategy_detail.py`): one leg per round trip, PER CONTRACT, with its
 * session date and its entry and exit minute. Everything here is a what-if over that record —
 * a replay or paper estimate drawn in the browser, never a forecast, and nothing in FinCAS
 * reads it back.
 *
 * Two ways sleeves combine:
 *
 * - **separate books** — each sleeve's trades counted on their own: Σ contracts × net per contract.
 * - **netting** — the sleeves share one account. In each minute the sleeves' position changes
 *   are summed and only the net change pays costs: a long 2 and a short 2 in the same minute
 *   trade nothing. Each leg keeps its own replayed fill prices, so netting changes the costs and
 *   the exposure, never the gross. A sleeve's own same-minute exit-and-re-entry is kept as its
 *   record charged it: netting offsets only BETWEEN sleeves, so a portfolio whose sleeves never
 *   trade in the same minute nets to exactly the separate-books total.
 *
 * Statistics follow `strategy_detail.series` (per traded session, sample standard deviation,
 * Sharpe annualised over 252 sessions and only from 20 sessions, t-statistic from 5), so one
 * sleeve at one contract reproduces the strategy dashboard's replay figures.
 */

/** `[date, entry_min_utc, exit_min_utc, direction, entry, exit, fees, net, contracts]` — per contract. */
export type Leg = [string, number, number, number, number, number, number, number, number];

export const PERIODS = 252;
export const MIN_SHARPE_SESSIONS = 20;
export const MIN_KELLY_SESSIONS = 20;

export type CombineMode = "netting" | "separate";

export interface SleeveInput {
  key: string;
  legs: Leg[];
  /** Contracts this sleeve trades (may be 0). */
  contracts: number;
}

export interface Session {
  date: string;
  /** Σ contracts × gross per contract (before costs). */
  gross: number;
  costsSeparate: number;
  costsNetted: number;
  separate: number;
  netted: number;
  /** Largest |Σ positions| inside the session (shared account). */
  peakNet: number;
  /** Largest Σ |positions| inside the session (each sleeve on its own). */
  peakGross: number;
  /** Net P&L per sleeve (separate basis), keyed by sleeve key. */
  bySleeve: Record<string, number>;
}

type Event = { minute: number; sleeve: number; delta: number; traffic: number; cost: number };

/** One session's legs for every sleeve, combined both ways. `legs[i]` belongs to `sleeves[i]`. */
export function combineSession(date: string, sleeves: { key: string; contracts: number; legs: Leg[] }[]): Session {
  let gross = 0;
  let costsSeparate = 0;
  const bySleeve: Record<string, number> = {};
  const events: Event[] = [];
  sleeves.forEach((s, i) => {
    const n = s.contracts;
    if (!(n > 0)) return;
    for (const leg of s.legs) {
      const [, entryMin, exitMin, dir, , , fees, net] = leg;
      const side = (fees / 2) * n; // each side pays half the round trip's fee
      gross += (net + fees) * n;
      costsSeparate += fees * n;
      bySleeve[s.key] = (bySleeve[s.key] ?? 0) + net * n;
      const d = dir > 0 ? 1 : -1;
      events.push({ minute: entryMin, sleeve: i, delta: d * n, traffic: n, cost: side });
      events.push({ minute: exitMin, sleeve: i, delta: -d * n, traffic: n, cost: side });
    }
  });
  events.sort((a, b) => a.minute - b.minute);

  let costsNetted = 0;
  let peakNet = 0;
  let peakGross = 0;
  const pos = new Map<number, number>();
  for (let k = 0; k < events.length; ) {
    const minute = events[k]!.minute;
    // Per sleeve this minute: its signed change, the contracts its record traded, what it paid.
    const per = new Map<number, { delta: number; traffic: number; cost: number }>();
    for (; k < events.length && events[k]!.minute === minute; k++) {
      const e = events[k]!;
      const p = per.get(e.sleeve) ?? { delta: 0, traffic: 0, cost: 0 };
      p.delta += e.delta;
      p.traffic += e.traffic;
      p.cost += e.cost;
      per.set(e.sleeve, p);
    }
    let netDelta = 0;
    let absDelta = 0;
    let weighted = 0;
    for (const [sleeve, p] of per) {
      const perContract = p.traffic > 0 ? p.cost / p.traffic : 0;
      const own = Math.abs(p.delta);
      costsNetted += (p.traffic - own) * perContract; // the sleeve's own offset, as its record paid
      netDelta += p.delta;
      absDelta += own;
      weighted += own * perContract;
      pos.set(sleeve, (pos.get(sleeve) ?? 0) + p.delta);
    }
    if (absDelta > 0) costsNetted += Math.abs(netDelta) * (weighted / absDelta);
    let net = 0;
    let grossPos = 0;
    for (const v of pos.values()) {
      net += v;
      grossPos += Math.abs(v);
    }
    peakNet = Math.max(peakNet, Math.abs(net));
    peakGross = Math.max(peakGross, grossPos);
  }
  return {
    date,
    gross,
    costsSeparate,
    costsNetted,
    separate: gross - costsSeparate,
    netted: gross - costsNetted,
    peakNet,
    peakGross,
    bySleeve,
  };
}

/** Every session any sized sleeve traded, in date order. `since` drops earlier sessions. */
export function combine(sleeves: SleeveInput[], since?: string): Session[] {
  const byDate = new Map<string, Leg[][]>();
  sleeves.forEach((s, i) => {
    if (!(s.contracts > 0)) return;
    for (const leg of s.legs) {
      if (since && leg[0] < since) continue;
      let row = byDate.get(leg[0]);
      if (!row) {
        row = sleeves.map(() => []);
        byDate.set(leg[0], row);
      }
      row[i]!.push(leg);
    }
  });
  return Array.from(byDate.keys())
    .sort()
    .map((d) => combineSession(d, sleeves.map((s, i) => ({ key: s.key, contracts: s.contracts, legs: byDate.get(d)![i]! }))));
}

/** Per-contract net by session for one sleeve (the series Kelly is estimated from). */
export function perContractDaily(legs: Leg[], since?: string): [string, number][] {
  const m = new Map<string, number>();
  for (const leg of legs) {
    if (since && leg[0] < since) continue;
    m.set(leg[0], (m.get(leg[0]) ?? 0) + leg[7]);
  }
  return Array.from(m.entries()).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

// ── sizing ───────────────────────────────────────────────────────────────────

/** Normalised weights; all-zero or negative input is refused (null), never defaulted. */
export function normaliseWeights(w: number[]): number[] | null {
  if (w.some((x) => !Number.isFinite(x) || x < 0)) return null;
  const s = w.reduce((a, b) => a + b, 0);
  return s > 0 ? w.map((x) => x / s) : null;
}

/** The operator's rule: floor(capital / capital-per-contract). Null on a non-positive divisor. */
export function fixedContracts(capital: number, perContract: number): number | null {
  if (!(perContract > 0) || !Number.isFinite(capital)) return null;
  return capital <= 0 ? 0 : Math.floor(capital / perContract + 1e-9);
}

export interface KellyResult {
  contracts: number | null;
  /** Full-Kelly contracts before the fraction and the cap: capital × mean ÷ variance. */
  full: number | null;
  mean: number | null;
  variance: number | null;
  sessions: number;
  capped: boolean;
  reason: string | null;
}

/**
 * Kelly contracts for one sleeve from its per-contract session P&L: full Kelly is
 * capital × mean ÷ variance (the growth-optimal count for a P&L of that mean and variance,
 * the same estimate `libs/lft/risk_profile.py` uses, population variance), times `fraction`,
 * floored and capped at `cap`. Fewer than 20 sessions is refused; no edge sizes to 0.
 */
export function kellyContracts(pnl: number[], capital: number, fraction: number, cap: number): KellyResult {
  const n = pnl.length;
  const none = (reason: string): KellyResult => ({ contracts: null, full: null, mean: null, variance: null, sessions: n, capped: false, reason });
  if (n < MIN_KELLY_SESSIONS) return none(`${n} sessions; Kelly needs ${MIN_KELLY_SESSIONS}`);
  if (!(fraction > 0) || !(capital > 0)) return none("capital and fraction must be positive");
  const mean = pnl.reduce((a, b) => a + b, 0) / n;
  const variance = pnl.reduce((a, x) => a + (x - mean) ** 2, 0) / n;
  if (!(variance > 0)) return { ...none("no variance"), mean, variance };
  if (mean <= 0) return { contracts: 0, full: 0, mean, variance, sessions: n, capped: false, reason: "no edge in this record" };
  const full = (capital * mean) / variance;
  const raw = Math.floor(fraction * full + 1e-9);
  const c = Number.isFinite(cap) && cap >= 0 ? Math.min(raw, Math.floor(cap)) : raw;
  return { contracts: c, full, mean, variance, sessions: n, capped: c < raw, reason: null };
}

// ── statistics ───────────────────────────────────────────────────────────────

export interface Stats {
  net: number;
  sessions: number;
  first: string;
  last: string;
  avg: number;
  sd: number | null;
  hit: number;
  sharpe: number | null;
  tStat: number | null;
  maxDd: number;
  maxDdFrom: string | null;
  maxDdTo: string | null;
  currentDd: number;
  longestUnderwater: number;
  best: { day: string; pnl: number };
  worst: { day: string; pnl: number };
  /** Calendar years spanned, first to last session. */
  years: number;
  /** Net per calendar year; null under 20 sessions, where annualising says nothing. */
  perYear: number | null;
  curve: [string, number, number][];
}

/** `strategy_detail.series`, in the browser: a performance block over the sessions given. */
export function stats(daily: [string, number][]): Stats | null {
  const n = daily.length;
  if (!n) return null;
  const pnl = daily.map((d) => d[1]);
  const total = pnl.reduce((a, b) => a + b, 0);
  const mean = total / n;
  const sd = n > 1 ? Math.sqrt(pnl.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)) : null;
  let cum = 0;
  let peak = 0;
  let peakDay = daily[0]![0];
  let maxDd = 0;
  let from: string | null = null;
  let to: string | null = null;
  let under = 0;
  let longest = 0;
  const curve: [string, number, number][] = [];
  let bi = 0;
  let wi = 0;
  daily.forEach(([d, x], i) => {
    cum += x;
    if (cum >= peak) {
      peak = cum;
      peakDay = d;
      under = 0;
    } else {
      under += 1;
      longest = Math.max(longest, under);
    }
    const dd = cum - peak;
    if (dd < maxDd) {
      maxDd = dd;
      from = peakDay;
      to = d;
    }
    curve.push([d, cum, dd]);
    if (x > pnl[bi]!) bi = i;
    if (x < pnl[wi]!) wi = i;
  });
  const first = daily[0]![0];
  const last = daily[n - 1]![0];
  const years = Math.max((Date.parse(last) - Date.parse(first)) / (365.25 * 86400e3), 1 / 365.25);
  return {
    net: total,
    sessions: n,
    first,
    last,
    avg: mean,
    sd,
    hit: pnl.filter((x) => x > 0).length / n,
    sharpe: n >= MIN_SHARPE_SESSIONS && sd && sd > 0 ? (mean / sd) * Math.sqrt(PERIODS) : null,
    tStat: n >= 5 && sd && sd > 0 ? (mean / sd) * Math.sqrt(n) : null,
    maxDd,
    maxDdFrom: from,
    maxDdTo: to,
    currentDd: cum - peak,
    longestUnderwater: longest,
    best: { day: daily[bi]![0], pnl: pnl[bi]! },
    worst: { day: daily[wi]![0], pnl: pnl[wi]! },
    years,
    perYear: n >= MIN_SHARPE_SESSIONS ? total / years : null,
    curve,
  };
}

/** Deterministic PRNG (mulberry32), so the same inputs always draw the same bootstrap. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Max drawdown (≤ 0) of a P&L sequence, from a start at 0. */
export function maxDrawdown(pnl: number[]): number {
  let cum = 0;
  let peak = 0;
  let dd = 0;
  for (const x of pnl) {
    cum += x;
    if (cum > peak) peak = cum;
    if (cum - peak < dd) dd = cum - peak;
  }
  return dd;
}

/**
 * The spread of the worst drawdown over `horizon` sessions, resampling the record's own
 * sessions with replacement (seeded). An estimate from the record, not a forecast: it assumes
 * the sessions ahead look like the ones behind, in any order.
 */
export function bootstrapDrawdown(pnl: number[], horizon = PERIODS, paths = 2000, seed = 1): { median: number; p95: number; paths: number } | null {
  if (pnl.length < MIN_SHARPE_SESSIONS || horizon < 1 || paths < 1) return null;
  const r = rng(seed);
  const dds: number[] = [];
  const draw = new Array<number>(horizon);
  for (let p = 0; p < paths; p++) {
    for (let i = 0; i < horizon; i++) draw[i] = pnl[Math.floor(r() * pnl.length)]!;
    dds.push(maxDrawdown(draw));
  }
  dds.sort((a, b) => a - b); // most negative first
  const q = (f: number) => dds[Math.min(dds.length - 1, Math.floor(f * (dds.length - 1)))]!;
  return { median: q(0.5), p95: q(0.05), paths };
}

/** Net, sessions, worst session and max drawdown inside each calendar year. */
export function byYear(daily: [string, number][]): { year: string; net: number; sessions: number; worst: number; maxDd: number }[] {
  const m = new Map<string, number[]>();
  for (const [d, x] of daily) {
    const y = d.slice(0, 4);
    const row = m.get(y) ?? [];
    row.push(x);
    m.set(y, row);
  }
  return Array.from(m.entries())
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([year, xs]) => ({ year, net: xs.reduce((a, b) => a + b, 0), sessions: xs.length, worst: Math.min(...xs), maxDd: maxDrawdown(xs) }));
}
