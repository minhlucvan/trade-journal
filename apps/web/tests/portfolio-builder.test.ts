import { describe, expect, it } from "vitest";
import {
  bootstrapDrawdown,
  byYear,
  combine,
  combineSession,
  fixedContracts,
  kellyContracts,
  maxDrawdown,
  normaliseWeights,
  perContractDaily,
  stats,
  type Leg,
} from "@/lib/portfolio-builder";

// [date, entry_min_utc, exit_min_utc, direction, entry, exit, fees, net, contracts] — per contract.
const FEE = 40_000;
const leg = (date: string, a: number, b: number, dir: number, points: number): Leg => [
  date,
  a,
  b,
  dir,
  1800,
  1800 + dir * points,
  FEE,
  points * 100_000 - FEE,
  1,
];

describe("combine", () => {
  it("separate books is contracts × net per contract", () => {
    const s = combineSession("2026-12-01", [
      { key: "a", contracts: 3, legs: [leg("2026-12-01", 120, 200, 1, 2)] },
      { key: "b", contracts: 2, legs: [leg("2026-12-01", 130, 210, -1, 1)] },
    ]);
    expect(s.separate).toBeCloseTo(3 * (200_000 - FEE) + 2 * (100_000 - FEE));
    expect(s.costsSeparate).toBeCloseTo(5 * FEE);
    expect(s.bySleeve).toEqual({ a: 3 * (200_000 - FEE), b: 2 * (100_000 - FEE) });
  });

  it("netting reproduces separate books when no two sleeves trade in the same minute", () => {
    const days = ["2026-12-01", "2026-12-02", "2026-12-03"];
    const a = days.flatMap((d, i) => [leg(d, 120, 180, 1, 3 - i), leg(d, 180, 240, 1, -1)]); // own re-entry at 180
    const b = days.flatMap((d, i) => [leg(d, 150, 300, -1, i), leg(d, 301, 400, 1, 2)]); // overlaps a in time, never in minute
    const out = combine([
      { key: "a", contracts: 4, legs: a },
      { key: "b", contracts: 3, legs: b },
    ]);
    expect(out.map((s) => s.date)).toEqual(days);
    for (const s of out) {
      expect(s.netted).toBeCloseTo(s.separate, 6);
      expect(s.costsNetted).toBeCloseTo(s.costsSeparate, 6);
    }
    // ...but the shared account holds less: a long 4 against b short 3 nets to 1.
    expect(out[0]!.peakNet).toBe(4);
    expect(out[0]!.peakGross).toBe(7);
  });

  it("a long 2 and a short 2 in the same minute trade nothing", () => {
    const s = combineSession("2026-12-01", [
      { key: "a", contracts: 2, legs: [leg("2026-12-01", 120, 200, 1, 1)] },
      { key: "b", contracts: 2, legs: [leg("2026-12-01", 120, 200, -1, -1)] },
    ]);
    expect(s.costsNetted).toBe(0);
    expect(s.peakNet).toBe(0);
    expect(s.peakGross).toBe(4);
    // Gross is unchanged by netting: +1 point long and -1 point short at the same prices cancel.
    expect(s.netted).toBeCloseTo(s.gross);
    expect(s.netted - s.separate).toBeCloseTo(4 * FEE);
  });

  it("one sleeve's exit and another's entry in the same minute net away", () => {
    const s = combineSession("2026-12-01", [
      { key: "a", contracts: 1, legs: [leg("2026-12-01", 120, 180, 1, 1)] },
      { key: "b", contracts: 1, legs: [leg("2026-12-01", 180, 240, 1, 1)] },
    ]);
    // a sells 1 and b buys 1 at minute 180: one round trip of fees saved (two sides).
    expect(s.costsSeparate - s.costsNetted).toBeCloseTo(FEE);
  });

  it("same direction in the same minute saves nothing", () => {
    const s = combineSession("2026-12-01", [
      { key: "a", contracts: 2, legs: [leg("2026-12-01", 120, 200, 1, 1)] },
      { key: "b", contracts: 1, legs: [leg("2026-12-01", 120, 200, 1, 1)] },
    ]);
    expect(s.costsNetted).toBeCloseTo(s.costsSeparate);
    expect(s.peakNet).toBe(3);
  });

  it("a zero-contract sleeve contributes nothing, not even a session", () => {
    const out = combine([
      { key: "a", contracts: 0, legs: [leg("2026-12-01", 120, 200, 1, 1)] },
      { key: "b", contracts: 1, legs: [leg("2026-12-02", 120, 200, 1, 1)] },
    ]);
    expect(out.map((s) => s.date)).toEqual(["2026-12-02"]);
  });

  it("since drops earlier sessions", () => {
    const legs = [leg("2026-12-01", 120, 200, 1, 1), leg("2026-12-03", 120, 200, 1, 1)];
    expect(combine([{ key: "a", contracts: 1, legs }], "2026-12-03").map((s) => s.date)).toEqual(["2026-12-03"]);
    expect(perContractDaily(legs, "2026-12-02")).toEqual([["2026-12-03", 100_000 - FEE]]);
  });
});

describe("sizing", () => {
  it("capital per contract is floor(capital / X)", () => {
    expect(fixedContracts(200_000_000, 25_000_000)).toBe(8);
    expect(fixedContracts(224_999_999, 25_000_000)).toBe(8);
    expect(fixedContracts(225_000_000, 25_000_000)).toBe(9);
    expect(fixedContracts(10_000_000, 25_000_000)).toBe(0);
    expect(fixedContracts(1e9, 0)).toBeNull();
  });

  it("weights normalise, and an all-zero or negative set is refused", () => {
    expect(normaliseWeights([1, 1, 2])).toEqual([0.25, 0.25, 0.5]);
    expect(normaliseWeights([0, 0])).toBeNull();
    expect(normaliseWeights([1, -1])).toBeNull();
  });

  it("Kelly is capital × mean ÷ variance, fractioned, floored and capped", () => {
    // mean 100k, population variance 1e12 (±1M around it)
    const pnl = Array.from({ length: 40 }, (_, i) => (i % 2 ? 1_100_000 : -900_000));
    const k = kellyContracts(pnl, 200_000_000, 1, 1000);
    expect(k.mean).toBeCloseTo(100_000);
    expect(k.variance).toBeCloseTo(1e12);
    expect(k.full).toBeCloseTo(20); // 2e8 × 1e5 / 1e12
    expect(k.contracts).toBe(20);
    expect(kellyContracts(pnl, 200_000_000, 0.25, 1000).contracts).toBe(5);
    const capped = kellyContracts(pnl, 200_000_000, 1, 8);
    expect([capped.contracts, capped.capped]).toEqual([8, true]);
  });

  it("Kelly refuses a short record and sizes no edge to zero", () => {
    expect(kellyContracts([1, 2, 3], 1e8, 0.25, 8)).toMatchObject({ contracts: null, sessions: 3 });
    const losing = Array.from({ length: 30 }, (_, i) => (i % 2 ? 100 : -200));
    expect(kellyContracts(losing, 1e8, 0.25, 8)).toMatchObject({ contracts: 0, reason: "no edge in this record" });
  });
});

describe("stats", () => {
  it("matches strategy_detail.series on drawdown, streak-free fields and Sharpe gating", () => {
    const s = stats([
      ["2026-11-02", 5e6],
      ["2026-11-03", -8e6],
      ["2026-11-04", -1e6],
      ["2026-11-05", 6e6],
    ])!;
    // The same fixture as libs/journalexport/tests/test_strategy_detail.py::test_drawdown_streaks_and_tables
    expect([s.net, s.sessions, s.maxDd]).toEqual([2e6, 4, -9e6]);
    expect([s.maxDdFrom, s.maxDdTo]).toEqual(["2026-11-02", "2026-11-04"]);
    expect(s.currentDd).toBe(-3e6);
    expect(s.longestUnderwater).toBe(3);
    expect(s.worst).toEqual({ day: "2026-11-03", pnl: -8e6 });
    expect(s.sharpe).toBeNull();
    expect(s.perYear).toBeNull(); // four sessions are not a year
    expect(stats([])).toBeNull();
  });

  it("byYear groups sessions by calendar year, newest first", () => {
    expect(
      byYear([
        ["2025-12-30", 5],
        ["2026-01-02", -3],
        ["2026-01-03", -2],
        ["2026-01-05", 4],
      ]),
    ).toEqual([
      { year: "2026", net: -1, sessions: 3, worst: -3, maxDd: -5 },
      { year: "2025", net: 5, sessions: 1, worst: 5, maxDd: 0 },
    ]);
  });

  it("maxDrawdown starts from zero", () => {
    expect(maxDrawdown([-5, 3, -4, 10])).toBe(-6);
    expect(maxDrawdown([1, 2])).toBe(0);
  });

  it("the bootstrap is deterministic and its tail is no better than its median", () => {
    const pnl = Array.from({ length: 100 }, (_, i) => ((i * 37) % 11) - 5);
    const a = bootstrapDrawdown(pnl, 60, 500, 7)!;
    expect(bootstrapDrawdown(pnl, 60, 500, 7)).toEqual(a);
    expect(a.p95).toBeLessThanOrEqual(a.median);
    expect(bootstrapDrawdown(pnl.slice(0, 5))).toBeNull();
  });
});
