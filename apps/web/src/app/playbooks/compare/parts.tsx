"use client";

/**
 * LOCAL PATCH (FinCAS): building blocks shared by the compare page and its portfolio builder —
 * formatting (the strategy dashboard's rules), cards, segmented controls, series dots and the
 * overlaid-lines chart. Moved out of `page.tsx` because a Next.js page may export nothing else.
 */
import { useMemo } from "react";
import * as echarts from "echarts/core";
import { DataZoomComponent, LegendComponent } from "echarts/components";
import type { EChartsOption } from "echarts";
import { EChart } from "@/components/charts/echart";
import { useVizTokens, type VizTokens } from "@/components/charts/tokens";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

echarts.use([DataZoomComponent, LegendComponent]);

export type N = number | null;

// ── formatting (same rules as the strategy dashboard) ───────────────────────

export const sign = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "");
export const m = (v: N | undefined, signed = true) => {
  if (v == null || !Number.isFinite(v)) return "–";
  const a = Math.abs(v);
  const s = signed ? sign(v) : v < 0 ? "−" : "";
  if (a >= 1e9) return `${s}${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${s}${(a / 1e6).toFixed(a >= 1e8 ? 0 : 1)}M`;
  if (a >= 1e3) return `${s}${Math.round(a / 1e3)}k`;
  return `${s}${Math.round(a)}`;
};
export const full = (v: N | undefined) =>
  v == null ? "–" : `${sign(v)}${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
export const pct = (v: N | undefined, d = 0) => (v == null ? "–" : `${(v * 100).toFixed(d)}%`);
export const x2 = (v: N | undefined) => (v == null ? "–" : v.toFixed(2));
export const tone = (v: N | undefined) => (v == null || v === 0 ? "" : v > 0 ? "text-profit" : "text-loss");

// ── building blocks ──────────────────────────────────────────────────────────

export function Section({ title, sub, children, right }: { title: string; sub?: string; children: React.ReactNode; right?: React.ReactNode }) {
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

export function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { key: T; label: string }[] }) {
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

export function useColor(i: number) {
  const t = useVizTokens();
  return t ? t.series[i % t.series.length] : "currentColor";
}

export function Dot({ i }: { i: number }) {
  const c = useColor(i);
  return <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: c }} />;
}

// ── charts ───────────────────────────────────────────────────────────────────

export const axisCommon = (t: VizTokens) => ({
  axisLine: { lineStyle: { color: t.baseline } },
  axisLabel: { color: t.inkMuted, fontSize: 10 },
  splitLine: { lineStyle: { color: t.gridline } },
});
export const tooltipCommon = (t: VizTokens) => ({
  backgroundColor: t.card,
  borderColor: t.border,
  textStyle: { color: t.foreground, fontSize: 12 },
});

export type Line = { name: string; color: number; data: [string, number][]; dashed?: boolean };

export function LinesChart({ series, height = 300, zeroLine = false, area = false, legend = true }: { series: Line[]; height?: number; zeroLine?: boolean; area?: boolean; legend?: boolean }) {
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
          lineStyle: { color: c, width: s.dashed ? 1.2 : 1.6, type: s.dashed ? ("dashed" as const) : ("solid" as const) },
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
