"use client";

/**
 * LOCAL PATCH (FinCAS): the firm's Portfolio — balance sheet, risk and ALM.
 *
 * Everything shown is computed by FinCAS (libs/portfolio/balance_sheet.py, perf.py) and read
 * from `/portfolio.json`; the page lays it out and computes nothing but widths. A figure
 * FinCAS could not establish arrives as null and is shown as "–" with its reason, never 0.
 * Paper sleeves are a separate panel and never enter the firm's totals.
 */
import { Suspense, useEffect, useState } from "react";
import { FilterBar } from "@/components/filter-bar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";

type N = number | null;
interface Line {
  id: string; name: string; cls: string; value_vnd: N; status: string; valued_on: string | null;
  source: string; liquidity_days: N; venue: string; note: string; gross_notional_vnd: number; cash_vnd: N;
}
interface Debt {
  id: string; name: string; kind: string; lender: string; principal_vnd: N; limit_vnd: N; rate_pct: N;
  payment_vnd_per_year: number; maturity: string | null; valued_on: string | null; source: string; status: string;
}
interface Check { key: string; label: string; value: N; threshold: N; status: string; detail: string; unit: string }
interface Stats {
  n: number; cumulative?: N; annualised?: N; volatility?: N; sharpe?: N; sortino?: N; max_dd?: N;
  current_dd?: N; calmar?: N; var95?: N; var99?: N; es95?: N; var95_vnd?: N; es95_vnd?: N;
  skew?: N; kurtosis?: N; kelly_leverage?: N;
}
interface Doc {
  generated_at: string; as_of: string; status: string; reasons: string[];
  summary: {
    equity: N; total_assets: N; total_debt: N; debt_to_assets: N; leverage: N; gross_notional: number;
    liquid_vnd: number; coverage: N; var95_vnd: N; es95_vnd: N; current_dd: N;
  };
  assets: Line[]; liabilities: Debt[];
  allocation: { by_class: Record<string, number>; by_venue: Record<string, number>; by_liquidity: Record<string, number>; caps: Record<string, number> };
  alm: Check[];
  liquidation_order: { id: string; name: string; class: string; value_vnd: number; liquidity_days: N; cumulative_vnd: number }[];
  risk: {
    assets: (Stats & { id: string; name: string; class: string; value_vnd: N; risk_share: N })[];
    firm_var: { var: N; es: N; var_pct?: N; es_pct?: N; days?: number; from?: string; to?: string; reason: string };
    book: Stats;
    kelly: null | { p: number; b: number; ev: number; f_star: number; half_kelly: number; n: number;
      kelly_leverage: N; half_kelly_leverage: N; current_leverage: N; book_equity: N };
  };
  history: { book: { as_of: string; equity: number; flow: number }[]; book_index: number[]; sheet: { as_of: string; equity: N; total_debt: N; total_assets: N }[] };
  debt_service_vnd: N; costs_month_vnd: N;
  limits: Record<string, unknown>;
  paper: { status?: string; equity?: N; twr_pct?: N; sleeves?: number; excluded?: number; note?: string };
}

type Lang = "en" | "vi";
const T = {
  en: {
    title: "Portfolio", src: "Computed by FinCAS from the ledger, the reconciler's records and the live NAV. Refreshed",
    nav: "Firm NAV", assets: "Total assets", debt: "Total debt", dta: "Debt / assets", lev: "Leverage (close)",
    var: "1-day VaR 95%", dd: "Drawdown", liquid: "Liquid ≤30d", bs: "Balance sheet", asset: "Assets",
    liab: "Liabilities", cls: "Class", value: "Value", valued: "Valued", src2: "Source", liq: "Liquidity",
    noDebt: "No liabilities", alloc: "Allocation", byClass: "By asset class", byVenue: "By venue",
    byLiq: "By liquidity", cap: "cap", navTime: "NAV over time", navNote: "Performance is the time-weighted return of the live account (deposits removed). Equity includes deposits; dots are external flows, the dashed line the firm sheet (from the day the page went live).",
    risk: "Risk", perAsset: "Per asset (last 250 sessions)", firm: "Firm", kelly: "Kelly", alm: "ALM limits",
    limit: "Limit", status: "Status", detail: "Detail", ladder: "Liquidation order", cum: "Cumulative",
    debts: "Debt schedule", principal: "Drawn", lim: "Limit", rate: "Rate", pay: "Payment / yr", mat: "Maturity",
    paper: "Paper book (never summed with the firm)", contrib: "Risk share", sessions: "sessions",
    kellyNote: "Growth-optimal leverage of the record, read against 1.0 = the sizing it was earned at. Half-Kelly is the usual working ceiling.",
    warnings: "Not in the totals", none: "none",
  },
  vi: {
    title: "Danh mục", src: "FinCAS tính từ sổ cái, dữ liệu đối soát và NAV thực. Cập nhật",
    nav: "NAV công ty", assets: "Tổng tài sản", debt: "Tổng nợ", dta: "Nợ / tài sản", lev: "Đòn bẩy (cuối phiên)",
    var: "VaR 1 ngày 95%", dd: "Sụt giảm", liquid: "Thanh khoản ≤30 ngày", bs: "Bảng cân đối", asset: "Tài sản",
    liab: "Nợ phải trả", cls: "Loại", value: "Giá trị", valued: "Ngày định giá", src2: "Nguồn", liq: "Thanh khoản",
    noDebt: "Không có nợ", alloc: "Phân bổ", byClass: "Theo loại tài sản", byVenue: "Theo tài khoản",
    byLiq: "Theo thanh khoản", cap: "trần", navTime: "NAV theo thời gian", navNote: "Hiệu suất là lợi nhuận theo thời gian (TWR) của tài khoản thực, đã loại nạp/rút. Vốn gồm nạp/rút; chấm là dòng tiền, nét đứt là bảng cân đối công ty (từ ngày trang hoạt động).",
    risk: "Rủi ro", perAsset: "Theo tài sản (250 phiên gần nhất)", firm: "Toàn công ty", kelly: "Kelly", alm: "Giới hạn ALM",
    limit: "Ngưỡng", status: "Trạng thái", detail: "Chi tiết", ladder: "Thứ tự thanh lý", cum: "Lũy kế",
    debts: "Lịch nợ", principal: "Đã rút", lim: "Hạn mức", rate: "Lãi suất", pay: "Trả / năm", mat: "Đáo hạn",
    paper: "Sổ giấy (không cộng vào công ty)", contrib: "Tỷ trọng rủi ro", sessions: "phiên",
    kellyNote: "Đòn bẩy tối ưu tăng trưởng theo lịch sử, so với 1.0 = quy mô đã giao dịch. Nửa Kelly là trần thường dùng.",
    warnings: "Chưa tính vào tổng", none: "không",
  },
} as const;

const CLASS_NAMES: Record<Lang, Record<string, string>> = {
  en: { futures: "Futures", vn_stock: "VN stocks", gold: "Gold", crypto: "Crypto", bond: "Bonds", deposit: "Deposits", fund: "Funds", cash: "Cash", other: "Other" },
  vi: { futures: "Phái sinh", vn_stock: "Cổ phiếu VN", gold: "Vàng", crypto: "Tiền số", bond: "Trái phiếu", deposit: "Tiền gửi", fund: "Quỹ", cash: "Tiền mặt", other: "Khác" },
};
const PALETTE = ["#3b82f6", "#f59e0b", "#10b981", "#ef4444", "#8b5cf6", "#06b6d4", "#84cc16", "#f97316", "#64748b"];

const money = (v: N | undefined) =>
  v == null ? "–" : `${v < 0 ? "−" : ""}${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const mill = (v: N | undefined) => (v == null ? "–" : `${(v / 1e6).toLocaleString("en-US", { maximumFractionDigits: 1 })}M`);
const pct = (v: N | undefined, d = 1) => (v == null ? "–" : `${(v * 100).toFixed(d)}%`);
const num = (v: N | undefined, d = 2) => (v == null ? "–" : v.toFixed(d));
const tone = (v: N | undefined) => (v == null || v === 0 ? "" : v > 0 ? "text-profit" : "text-loss");

function fmt(c: Check) {
  if (c.value == null) return "–";
  if (c.unit === "x") return `${c.value.toFixed(2)}×`;
  if (c.unit === "months") return c.value.toFixed(1);
  if (c.unit === "vnd") return mill(c.value);
  return pct(c.value);
}
function fmtLimit(c: Check) {
  if (c.threshold == null) return "–";
  if (c.unit === "x") return `≥ ${c.threshold}×`;
  if (c.unit === "months") return `≥ ${c.threshold}`;
  if (c.unit === "vnd") return c.key === "forced_sale" ? `LTV ${pct(c.threshold, 0)}` : "≥ 0";
  if (c.key === "debt_to_assets") return `≤ ${pct(c.threshold, 0)}`;
  if (c.key === "drawdown") return `> ${pct(c.threshold, 0)}`;
  return pct(c.threshold, 0);
}
function StatusBadge({ s }: { s: string }) {
  const v = s === "PASS" || s === "OK" ? "profit" : s === "FAIL" || s === "REFUSED" ? "loss" : s === "N/A" ? "outline" : "secondary";
  return <Badge variant={v as "profit"} className="text-[10px]">{s}</Badge>;
}

export default function PortfolioPage() {
  return (
    <Suspense>
      <Portfolio />
    </Suspense>
  );
}

function Portfolio() {
  const { data, error } = useApi<Doc>("/portfolio.json");
  const [lang, setLang] = useState<Lang>("en");
  useEffect(() => {
    try {
      const v = localStorage.getItem("fincas-portfolio-lang");
      if (v === "vi" || v === "en") setLang(v);
    } catch {}
  }, []);
  const pick = (l: Lang) => {
    setLang(l);
    try {
      localStorage.setItem("fincas-portfolio-lang", l);
    } catch {}
  };
  const t = T[lang];
  return (
    <div>
      <FilterBar title={t.title} />
      <div className="space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {data ? `${t.src} ${new Date(data.generated_at).toLocaleString("en-GB", { timeZone: "Asia/Ho_Chi_Minh", hour12: false })} ICT · as of ${data.as_of}` : error ? `No portfolio data yet (${error}).` : "Loading…"}
          </p>
          <div className="flex items-center gap-2">
            {data && <StatusBadge s={data.status} />}
            <div className="flex overflow-hidden rounded-md border text-xs">
              {(["en", "vi"] as Lang[]).map((l) => (
                <button key={l} onClick={() => pick(l)} className={cn("px-2 py-1", lang === l ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>
                  {l.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </div>
        {data && <Body d={data} lang={lang} />}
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

function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-base font-semibold text-foreground">{title}</CardTitle>
        {right}
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  );
}

function Body({ d, lang }: { d: Doc; lang: Lang }) {
  const t = T[lang];
  const s = d.summary;
  const cn_ = CLASS_NAMES[lang];
  const ddLimits = { soft: Number(d.limits.soft_drawdown ?? 0.12), hard: Number(d.limits.max_drawdown ?? 0.2) };
  return (
    <>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
        <Tile label={t.nav} value={mill(s.equity)} sub="VND" />
        <Tile label={t.assets} value={mill(s.total_assets)} sub={s.coverage != null && s.coverage < 1 ? `coverage ${pct(s.coverage, 0)}` : undefined} />
        <Tile label={t.debt} value={mill(s.total_debt)} />
        <Tile label={t.dta} value={pct(s.debt_to_assets)} sub={`≤ ${pct(Number(d.limits.max_debt_to_assets ?? 0.4), 0)}`} />
        <Tile label={t.lev} value={s.leverage == null ? "–" : `${s.leverage.toFixed(2)}×`} sub={`gross ${mill(s.gross_notional)}`} />
        <Tile label={t.var} value={mill(s.var95_vnd)} sub={d.risk.firm_var.var_pct != null ? pct(d.risk.firm_var.var_pct, 2) : d.risk.firm_var.reason} className="text-loss" />
        <Tile label={t.dd} value={pct(s.current_dd)} sub={`${pct(ddLimits.soft, 0)} / ${pct(ddLimits.hard, 0)}`} className={tone(s.current_dd)} />
        <Tile label={t.liquid} value={mill(s.liquid_vnd)} />
      </div>
      {d.reasons.length > 0 && (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs">{d.reasons.join(" · ")}</p>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        <Section title={t.bs}>
          <SheetTable d={d} lang={lang} />
        </Section>
        <Section title={t.alloc}>
          <Bars title={t.byClass} data={d.allocation.by_class} names={cn_} caps={d.allocation.caps} capLabel={t.cap} />
          <Bars title={t.byVenue} data={d.allocation.by_venue} />
          <Bars title={t.byLiq} data={d.allocation.by_liquidity} order={["<=1d", "<=30d", "<=1y", ">1y", "unknown"]} />
        </Section>
      </div>

      <Section title={t.navTime}>
        <NavChart d={d} />
        <p className="text-xs text-muted-foreground">{t.navNote}</p>
      </Section>

      <Section title={t.risk}>
        <RiskBlock d={d} lang={lang} />
      </Section>

      <Section title={t.alm}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t.alm}</TableHead>
                <TableHead className="text-right">{t.value}</TableHead>
                <TableHead className="text-right">{t.limit}</TableHead>
                <TableHead>{t.status}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {d.alm.map((c) => (
                <TableRow key={c.key}>
                  <TableCell className="whitespace-normal">
                    <div className="font-medium">{c.label}</div>
                    <div className="text-xs text-muted-foreground">{c.detail}</div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{fmt(c)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{fmtLimit(c)}</TableCell>
                  <TableCell><StatusBadge s={c.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
      </Section>
      <div className="grid gap-4 xl:grid-cols-2">
        <Section title={t.ladder}>
          <div className="overflow-x-auto"><Table>
            <TableHeader>
              <TableRow>
                <TableHead>#</TableHead>
                <TableHead>{t.asset}</TableHead>
                <TableHead className="text-right">{t.value}</TableHead>
                <TableHead className="text-right">{t.cum}</TableHead>
                <TableHead className="text-right">{t.liq}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {d.liquidation_order.map((r, i) => (
                <TableRow key={r.id}>
                  <TableCell>{i + 1}</TableCell>
                  <TableCell>{r.name} <span className="text-xs text-muted-foreground">{cn_[r.class] ?? r.class}</span></TableCell>
                  <TableCell className="text-right tabular-nums">{mill(r.value_vnd)}</TableCell>
                  <TableCell className="text-right tabular-nums">{mill(r.cumulative_vnd)}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.liquidity_days == null ? "–" : `${r.liquidity_days}d`}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table></div>
        </Section>
        <Section title={t.debts} right={<span className="text-xs text-muted-foreground">{d.debt_service_vnd != null ? `debt service ${mill(d.debt_service_vnd)}/yr` : ""}</span>}>
        {d.liabilities.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t.noDebt}</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.liab}</TableHead>
                  <TableHead className="text-right">{t.principal}</TableHead>
                  <TableHead className="text-right">{t.lim}</TableHead>
                  <TableHead className="text-right">{t.rate}</TableHead>
                  <TableHead className="text-right">{t.pay}</TableHead>
                  <TableHead>{t.mat}</TableHead>
                  <TableHead>{t.status}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.liabilities.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="whitespace-normal">
                      <div className="font-medium">{l.name}</div>
                      <div className="text-xs text-muted-foreground">{l.kind} · {l.source}{l.valued_on ? ` · ${l.valued_on}` : ""}</div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{mill(l.principal_vnd)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {mill(l.limit_vnd)}
                      {l.limit_vnd && l.principal_vnd != null ? <UseBar used={l.principal_vnd / l.limit_vnd} /> : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{l.rate_pct == null ? "–" : `${l.rate_pct}%`}</TableCell>
                    <TableCell className="text-right tabular-nums">{mill(l.payment_vnd_per_year)}</TableCell>
                    <TableCell>{l.maturity ?? "–"}</TableCell>
                    <TableCell><StatusBadge s={l.status} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Section>
      </div>

      <Section title={t.paper}>
        <p className="text-sm">
          <StatusBadge s={d.paper.status ?? "–"} />{" "}
          {d.paper.equity != null ? `equity ${mill(d.paper.equity)} · TWR ${num(d.paper.twr_pct)}% · ${d.paper.sleeves} sleeves` : ""}
          <span className="text-xs text-muted-foreground"> {d.paper.note}</span>
        </p>
      </Section>
    </>
  );
}

function UseBar({ used }: { used: number }) {
  return (
    <div className="ml-auto mt-1 h-1.5 w-20 overflow-hidden rounded bg-muted">
      <div className={cn("h-full", used > 0.8 ? "bg-loss" : "bg-primary")} style={{ width: `${Math.min(100, used * 100)}%` }} />
    </div>
  );
}

function SheetTable({ d, lang }: { d: Doc; lang: Lang }) {
  const t = T[lang];
  const names = CLASS_NAMES[lang];
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t.asset}</TableHead>
            <TableHead>{t.cls}</TableHead>
            <TableHead className="text-right">{t.value}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {d.assets.map((a) => (
            <TableRow key={a.id}>
              <TableCell className="whitespace-normal">
                <div className="font-medium">{a.name} {a.status !== "OK" && <StatusBadge s={a.status} />}</div>
                <div className="text-xs text-muted-foreground">{a.valued_on ?? "–"} · {a.source}{a.note ? ` · ${a.note}` : ""}</div>
              </TableCell>
              <TableCell>{names[a.cls] ?? a.cls}</TableCell>
              <TableCell className="text-right tabular-nums">{money(a.value_vnd)}</TableCell>
            </TableRow>
          ))}
          <TableRow className="font-semibold">
            <TableCell colSpan={2}>{t.assets}</TableCell>
            <TableCell className="text-right tabular-nums">{money(d.summary.total_assets)}</TableCell>
          </TableRow>
          {d.liabilities.map((l) => (
            <TableRow key={l.id}>
              <TableCell className="whitespace-normal">
                <div className="font-medium">{l.name} {l.status !== "OK" && <StatusBadge s={l.status} />}</div>
                <div className="text-xs text-muted-foreground">{l.valued_on ?? "–"} · {l.kind}</div>
              </TableCell>
              <TableCell>{t.liab}</TableCell>
              <TableCell className="text-right tabular-nums text-loss">{l.principal_vnd == null ? "–" : `−${money(l.principal_vnd)}`}</TableCell>
            </TableRow>
          ))}
          <TableRow className="font-semibold">
            <TableCell colSpan={2}>{t.debt}</TableCell>
            <TableCell className="text-right tabular-nums text-loss">{d.summary.total_debt == null ? "–" : `−${money(d.summary.total_debt)}`}</TableCell>
          </TableRow>
          <TableRow className="border-t-2 text-base font-bold">
            <TableCell colSpan={2}>{t.nav}</TableCell>
            <TableCell className="text-right tabular-nums">{money(d.summary.equity)}</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>
  );
}

function Bars({ title, data, names, caps, capLabel, order }: {
  title: string; data: Record<string, number>; names?: Record<string, string>; caps?: Record<string, number>; capLabel?: string; order?: string[];
}) {
  const val = (k: string) => data[k] ?? 0;
  const keys = order ? order.filter((k) => k in data) : Object.keys(data).sort((a, b) => val(b) - val(a));
  const total = keys.reduce((s, k) => s + val(k), 0);
  if (!total) return null;
  const color = (i: number) => PALETTE[i % PALETTE.length] ?? "#64748b";
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-muted-foreground">{title}</div>
      <div className="flex h-4 w-full overflow-hidden rounded">
        {keys.map((k, i) => (
          <div key={k} title={`${k}: ${pct(val(k) / total)}`} style={{ width: `${(val(k) / total) * 100}%`, background: color(i) }} />
        ))}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {keys.map((k, i) => {
          const cap = caps?.[k];
          const share = val(k) / total;
          return (
            <span key={k} className="inline-flex items-center gap-1 tabular-nums">
              <span className="inline-block h-2 w-2 rounded-sm" style={{ background: color(i) }} />
              {names?.[k] ?? k} {pct(share)} · {mill(val(k))}
              {cap != null && cap < 1 ? <span className={cn("text-muted-foreground", share > cap && "text-loss")}> ({capLabel} {pct(cap, 0)})</span> : null}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function NavChart({ d }: { d: Doc }) {
  const [mode, setMode] = useState<"equity" | "twr">("twr");
  const pts = d.history.book;
  const sheet = d.history.sheet.filter((r) => r.equity != null);
  const W = 900, H = 220, P = 40;
  // Performance: the TWR index from FinCAS (one entry per NAV point; flows removed).
  const twr = pts.map((p, i) => ({ as_of: p.as_of, v: d.history.book_index[i] ?? null }));
  const series = mode === "twr"
    ? [{ rows: twr.filter((r): r is { as_of: string; v: number } => r.v != null), color: "#3b82f6", dash: "" }]
    : [
        { rows: pts.map((p) => ({ as_of: p.as_of, v: p.equity })), color: "#3b82f6", dash: "" },
        { rows: sheet.map((r) => ({ as_of: r.as_of, v: r.equity as number })), color: "#10b981", dash: "4 3" },
      ];
  const all = series.flatMap((x) => x.rows);
  if (pts.length < 2 || all.length < 2) return <p className="text-sm text-muted-foreground">Not enough history yet.</p>;
  const dates = Array.from(new Set(all.map((r) => r.as_of))).sort();
  const xi = new Map(dates.map((x, i) => [x, i]));
  const ys = all.map((r) => r.v);
  const lo = Math.min(...ys), hi = Math.max(...ys);
  const x = (k: string) => P + ((xi.get(k) ?? 0) / Math.max(1, dates.length - 1)) * (W - 2 * P);
  const y = (v: number) => H - P / 2 - ((v - lo) / Math.max(1e-9, hi - lo)) * (H - P);
  const label = (v: number) => (mode === "twr" ? `${((v - 1) * 100).toFixed(0)}%` : mill(v));
  const path = (rows: { as_of: string; v: number }[]) => rows.map((r, i) => `${i ? "L" : "M"}${x(r.as_of).toFixed(1)},${y(r.v).toFixed(1)}`).join("");
  return (
    <div className="w-full overflow-hidden">
      <div className="mb-1 flex w-fit overflow-hidden rounded-md border text-xs">
        {(["twr", "equity"] as const).map((m) => (
          <button key={m} onClick={() => setMode(m)} className={cn("px-2 py-1", mode === m ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>
            {m === "twr" ? "Performance (TWR)" : "Equity"}
          </button>
        ))}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full">
        {[lo, (lo + hi) / 2, hi].map((v) => (
          <g key={v}>
            <line x1={P} x2={W - P} y1={y(v)} y2={y(v)} stroke="currentColor" strokeOpacity={0.1} />
            <text x={2} y={y(v) + 3} fontSize={10} fill="currentColor" opacity={0.6}>{label(v)}</text>
          </g>
        ))}
        {mode === "twr" && lo < 1 && hi > 1 && <line x1={P} x2={W - P} y1={y(1)} y2={y(1)} stroke="currentColor" strokeOpacity={0.35} strokeDasharray="2 3" />}
        {series.map((sr, i) => sr.rows.length > 1 && <path key={i} d={path(sr.rows)} fill="none" stroke={sr.color} strokeWidth={1.8} strokeDasharray={sr.dash} />)}
        {mode === "equity" && pts.filter((p) => p.flow).map((p) => (
          <circle key={p.as_of} cx={x(p.as_of)} cy={y(p.equity)} r={4} fill={p.flow > 0 ? "#10b981" : "#ef4444"}>
            <title>{`${p.as_of} flow ${money(p.flow)}`}</title>
          </circle>
        ))}
        <text x={P} y={H - 2} fontSize={10} fill="currentColor" opacity={0.6}>{dates[0]}</text>
        <text x={W - P} y={H - 2} fontSize={10} fill="currentColor" opacity={0.6} textAnchor="end">{dates[dates.length - 1]}</text>
      </svg>
    </div>
  );
}

function RiskBlock({ d, lang }: { d: Doc; lang: Lang }) {
  const t = T[lang];
  const b = d.risk.book, k = d.risk.kelly, f = d.risk.firm_var;
  const names = CLASS_NAMES[lang];
  return (
    <>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
        <Tile label="Sharpe" value={num(b.sharpe)} sub={`${b.n} ${t.sessions}`} />
        <Tile label="Sortino" value={num(b.sortino)} />
        <Tile label="Vol (ann.)" value={pct(b.volatility)} />
        <Tile label="Max DD" value={pct(b.max_dd)} className="text-loss" />
        <Tile label="VaR 95" value={pct(b.var95, 2)} sub={`99%: ${pct(b.var99, 2)}`} />
        <Tile label="ES 95" value={pct(b.es95, 2)} />
        <Tile label={`${t.firm} VaR 95`} value={mill(f.var)} sub={f.reason || `${f.days} ${t.sessions} · ${pct(f.var_pct ?? null, 2)}`} />
        <Tile label={`${t.firm} ES 95`} value={mill(f.es)} sub={f.es_pct != null ? pct(f.es_pct, 2) : undefined} />
      </div>
      {k && (
        <div className="rounded-lg border p-3">
          <div className="mb-2 text-sm font-medium">{t.kelly}</div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
            <Tile label="Kelly leverage" value={k.kelly_leverage == null ? "–" : `${k.kelly_leverage.toFixed(2)}×`} />
            <Tile label="Half-Kelly" value={k.half_kelly_leverage == null ? "–" : `${k.half_kelly_leverage.toFixed(2)}×`} />
            <Tile label="Win rate" value={pct(k.p)} sub={`${k.n} ${t.sessions}`} />
            <Tile label="Payoff (W/L)" value={num(k.b)} />
            <Tile label="f* (bet)" value={pct(k.f_star)} sub={`½ ${pct(k.half_kelly)}`} />
            <Tile label="EV / session" value={mill(k.ev)} className={tone(k.ev)} />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">{t.kellyNote}</p>
        </div>
      )}
      <div className="overflow-x-auto">
        <div className="mb-1 text-xs font-medium text-muted-foreground">{t.perAsset}</div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t.asset}</TableHead>
              <TableHead className="text-right">{t.value}</TableHead>
              <TableHead className="text-right">Return</TableHead>
              <TableHead className="text-right">Vol</TableHead>
              <TableHead className="text-right">Sharpe</TableHead>
              <TableHead className="text-right">Max DD</TableHead>
              <TableHead className="text-right">VaR 95</TableHead>
              <TableHead className="text-right">ES 95</TableHead>
              <TableHead className="text-right">{t.contrib}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {d.risk.assets.map((a) => (
              <TableRow key={a.id}>
                <TableCell>{a.name} <span className="text-xs text-muted-foreground">{names[a.class] ?? a.class} · {a.n}d</span></TableCell>
                <TableCell className="text-right tabular-nums">{mill(a.value_vnd)}</TableCell>
                <TableCell className={cn("text-right tabular-nums", tone(a.cumulative))}>{pct(a.cumulative)}</TableCell>
                <TableCell className="text-right tabular-nums">{pct(a.volatility)}</TableCell>
                <TableCell className="text-right tabular-nums">{num(a.sharpe)}</TableCell>
                <TableCell className="text-right tabular-nums">{pct(a.max_dd)}</TableCell>
                <TableCell className="text-right tabular-nums">{mill(a.var95_vnd)}</TableCell>
                <TableCell className="text-right tabular-nums">{mill(a.es95_vnd)}</TableCell>
                <TableCell className="text-right tabular-nums">{pct(a.risk_share, 0)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
