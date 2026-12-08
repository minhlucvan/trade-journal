import { describe, it, expect } from "vitest";
import { instrumentOf } from "../src/instrument";
import { bySymbol } from "../src/aggregate";
import { dimensionKeys } from "../src/analysis";
import { buildRoundTrips } from "../src/round-trips";
import { fill } from "./helpers";

describe("instrumentOf (FinCAS)", () => {
  it("strips the sleeve suffix from the VN30F1M series", () => {
    expect(instrumentOf("VN30F1M-LOSS-BREAKER-ORB-TICK")).toBe("VN30F1M");
    expect(instrumentOf("VN30F1M-CLAUDE-DESK:OR_BREAK")).toBe("VN30F1M");
    expect(instrumentOf("VN30F1M")).toBe("VN30F1M");
  });
  it("rolls VN30F contract codes into VN30F1M", () => {
    expect(instrumentOf("41I1GB000-LOSS-BREAKER-ORB")).toBe("VN30F1M");
    expect(instrumentOf("41I1GC000")).toBe("VN30F1M");
  });
  it("passes everything else through", () => {
    expect(instrumentOf("HPG")).toBe("HPG");
    expect(instrumentOf("ES")).toBe("ES");
    expect(instrumentOf("BTC-USD")).toBe("BTC-USD");
    expect(instrumentOf("VN30F2M-X")).toBe("VN30F2M-X");
  });
  it("groups sleeves and contract months into one instrument row", () => {
    const trades = [
      ...buildRoundTrips([
        fill("VN30F1M-A", "buy", 1, 1000, "2026-03-09T03:30:00Z"),
        fill("VN30F1M-A", "sell", 1, 1010, "2026-03-09T04:30:00Z"),
        fill("41I1GB000-B", "buy", 1, 1000, "2026-03-10T03:30:00Z"),
        fill("41I1GB000-B", "sell", 1, 995, "2026-03-10T04:30:00Z"),
        fill("HPG", "buy", 100, 25, "2026-03-10T03:30:00Z"),
        fill("HPG", "sell", 100, 26, "2026-03-10T04:30:00Z"),
      ]),
    ];
    const keys = bySymbol(trades).map((b) => [b.key, b.trades]);
    expect(keys).toContainEqual(["VN30F1M", 2]);
    expect(keys).toContainEqual(["HPG", 1]);
    expect(keys).toHaveLength(2);
    expect(dimensionKeys(trades.find((t) => t.symbol.startsWith("41I1"))!, "symbol", "UTC")).toEqual(["VN30F1M"]);
  });
});
