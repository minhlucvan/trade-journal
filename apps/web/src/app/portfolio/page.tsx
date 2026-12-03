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
  source: string; liquidity_days: N; venue: string; note: string; gross_notional_vnd: number; cash_vnd: N; role: string;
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
  allocation: { by_class: Record<string, number>; by_venue: Record<string, number>; by_liquidity: Record<string, number>; by_role: Record<string, number>; caps: Record<string, number> };
  firm: { since: string | null; sessions: number; equity: N; net_contributed: N; cum_pnl: N; twr: N; sharpe: N; sortino: N;
    volatility: N; max_dd: N; current_dd: N; var95: N; var95_vnd: N; trading_assets: N; reserve_assets: number; reserve_share: N };
  alm: Check[];
  liquidation_order: { id: string; name: string; class: string; value_vnd: number; liquidity_days: N; cumulative_vnd: number }[];
  risk: {
    assets: (Stats & { id: string; name: string; class: string; value_vnd: N; risk_share: N })[];
    firm_var: { var: N; es: N; var_pct?: N; es_pct?: N; days?: number; from?: string; to?: string; reason: string };
    book: Stats;
    kelly: null | { p: number; b: number; ev: number; f_star: number; half_kelly: number; n: number;
      kelly_leverage: N; half_kelly_leverage: N; current_leverage: N; book_equity: N };
  };
  history: { book: { as_of: string; equity: number; flow: number; cum_pnl: number; drawdown: number }[]; book_index: number[]; sheet: { as_of: string; equity: N; total_debt: N; total_assets: N }[] };
  debt_service_vnd: N; costs_month_vnd: N;
  limits: Record<string, unknown>;
  paper: { status?: string; equity?: N; twr_pct?: N; sleeves?: number; excluded?: number; note?: string };
  strategies?: Desk;
}
interface Perf {
  net: number; sessions: number; first: string | null; last: string | null; hit: N; profit_factor: N; avg: N;
  best: N; worst: N; max_dd: number; sharpe: N; last20: N; last20_n: number; last30d: number; curve: [string, number][]; share?: number;
}
interface StratRow {
  strategy: string; status: string; in_book: boolean; weight_pct: N; session_stop_vnd: N; start_equity_vnd: N;
  live: Perf | null; paper: Perf | null;
}
interface Desk {
  basis?: string; notes: string[]; rows: StratRow[]; live_total?: number; live_curve?: [string, number][];
  book?: { weights: Record<string, number>; expansion_order: string[] };
}

type Lang = "en" | "vi";
const T = {
  en: {
    title: "Portfolio", src: "Computed by FinCAS from the ledger, the reconciler's records and the live NAV. Refreshed",
    nav: "Firm NAV", assets: "Total assets", debt: "Total debt", dta: "Debt / assets", lev: "Leverage (close)",
    var: "1-day VaR 95%", dd: "Drawdown", liquid: "Liquid ≤30d", bs: "Balance sheet", asset: "Assets",
    liab: "Liabilities", cls: "Class", value: "Value", valued: "Valued", src2: "Source", liq: "Liquidity",
    noDebt: "No liabilities", alloc: "Allocation", byClass: "By asset class", byVenue: "By venue",
    byLiq: "By liquidity", cap: "cap", navTime: "NAV over time", navNote: "Accumulated P&L and return remove deposits and withdrawals; equity includes them (dots mark the flows). Drawdown is on the time-weighted return, with the de-gear and halt levels.",
    risk: "Risk", perAsset: "Per asset (last 250 sessions)", firm: "Firm", kelly: "Kelly", alm: "ALM limits",
    limit: "Limit", status: "Status", detail: "Detail", ladder: "Liquidation order", cum: "Cumulative",
    debts: "Debt schedule", principal: "Drawn", lim: "Limit", rate: "Rate", pay: "Payment / yr", mat: "Maturity",
    paper: "Paper book (never summed with the firm)", contrib: "Risk share", sessions: "sessions",
    kellyNote: "Growth-optimal leverage of the record, read against 1.0 = the sizing it was earned at. Half-Kelly is the usual working ceiling.",
    warnings: "Not in the totals", none: "none",
    firmTitle: "Quant firm · VN30F1M trading book", firmSub: "The firm's primary business. Everything else on this page is reserve or balance.",
    since: "since", tEquity: "Trading equity", cumPnl: "Accumulated P&L", twr: "Return (TWR)", curDd: "Current drawdown",
    contributed: "net capital in", sheetTitle: "Firm balance sheet", owner: "Owner NAV", ownerSub: "assets − debt",
    reserve: "Reserve assets", reserveSub: "of total assets", trading: "Trading capital", reserveGroup: "Reserve & balancing assets",
    byRole: "Trading vs reserve", chartTitle: "Accumulated equity & drawdown", ddPanel: "Drawdown (TWR, flows removed)",
    deGear: "de-gear", halt: "halt",
    desk: "Strategies on the desk", deskSub: "Allocation from the funded book (config/paper_book.yml); live from the account's venue fills, paper from the desk archives — net of fees, as traded.",
    alloc2: "Book allocation", liveCum: "Live P&L by strategy (cumulative)", strat: "Strategy", weight: "Weight", stop: "Session stop",
    live: "Live", paperCol: "Paper", sess: "Sess.", hit: "Hit", maxdd: "Max DD", l20: "Last 20", d30: "30 days", noTrades: "no trades yet",
    recon: "Attributed live P&L", reconOf: "vs account P&L", grpBook: "In the book", grpLive: "Live, not in the book", grpCand: "Live candidates", grpPaper: "Paper",
  },
  vi: {
    title: "Danh mục", src: "FinCAS tính từ sổ cái, dữ liệu đối soát và NAV thực. Cập nhật",
    nav: "NAV công ty", assets: "Tổng tài sản", debt: "Tổng nợ", dta: "Nợ / tài sản", lev: "Đòn bẩy (cuối phiên)",
    var: "VaR 1 ngày 95%", dd: "Sụt giảm", liquid: "Thanh khoản ≤30 ngày", bs: "Bảng cân đối", asset: "Tài sản",
    liab: "Nợ phải trả", cls: "Loại", value: "Giá trị", valued: "Ngày định giá", src2: "Nguồn", liq: "Thanh khoản",
    noDebt: "Không có nợ", alloc: "Phân bổ", byClass: "Theo loại tài sản", byVenue: "Theo tài khoản",
    byLiq: "Theo thanh khoản", cap: "trần", navTime: "NAV theo thời gian", navNote: "Lãi/lỗ lũy kế và lợi nhuận đã loại nạp/rút; vốn thì gồm nạp/rút (chấm là dòng tiền). Sụt giảm tính trên TWR, kèm mức giảm tỷ trọng và mức dừng.",
    risk: "Rủi ro", perAsset: "Theo tài sản (250 phiên gần nhất)", firm: "Toàn công ty", kelly: "Kelly", alm: "Giới hạn ALM",
    limit: "Ngưỡng", status: "Trạng thái", detail: "Chi tiết", ladder: "Thứ tự thanh lý", cum: "Lũy kế",
    debts: "Lịch nợ", principal: "Đã rút", lim: "Hạn mức", rate: "Lãi suất", pay: "Trả / năm", mat: "Đáo hạn",
    paper: "Sổ giấy (không cộng vào công ty)", contrib: "Tỷ trọng rủi ro", sessions: "phiên",
    kellyNote: "Đòn bẩy tối ưu tăng trưởng theo lịch sử, so với 1.0 = quy mô đã giao dịch. Nửa Kelly là trần thường dùng.",
    warnings: "Chưa tính vào tổng", none: "không",
    firmTitle: "Quỹ định lượng · sổ giao dịch VN30F1M", firmSub: "Hoạt động chính của công ty. Các tài sản khác trên trang là dự phòng hoặc cân bằng.",
    since: "từ", tEquity: "Vốn giao dịch", cumPnl: "Lãi/lỗ lũy kế", twr: "Lợi nhuận (TWR)", curDd: "Sụt giảm hiện tại",
    contributed: "vốn góp ròng", sheetTitle: "Bảng cân đối công ty", owner: "NAV chủ sở hữu", ownerSub: "tài sản − nợ",
    reserve: "Tài sản dự phòng", reserveSub: "trên tổng tài sản", trading: "Vốn giao dịch", reserveGroup: "Tài sản dự phòng & cân bằng",
    byRole: "Giao dịch / dự phòng", chartTitle: "Vốn lũy kế & sụt giảm", ddPanel: "Sụt giảm (TWR, đã loại nạp/rút)",
    deGear: "giảm tỷ trọng", halt: "dừng",
    desk: "Chiến lược trên bàn giao dịch", deskSub: "Phân bổ theo sổ được cấp vốn (config/paper_book.yml); thực từ khớp lệnh sàn, giấy từ lưu trữ của bàn — sau phí, theo khối lượng thực giao dịch.",
    alloc2: "Phân bổ sổ", liveCum: "Lãi/lỗ thực theo chiến lược (lũy kế)", strat: "Chiến lược", weight: "Tỷ trọng", stop: "Dừng phiên",
    live: "Thực", paperCol: "Giấy", sess: "Phiên", hit: "Thắng", maxdd: "Sụt giảm", l20: "20 phiên", d30: "30 ngày", noTrades: "chưa có lệnh",
    recon: "Lãi/lỗ thực đã phân bổ", reconOf: "so với lãi/lỗ tài khoản", grpBook: "Trong sổ", grpLive: "Thực, ngoài sổ", grpCand: "Ứng viên thực", grpPaper: "Giấy",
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
      <FirmHero d={d} lang={lang} dd={ddLimits} />

      <Section title={t.chartTitle}>
        <NavChart d={d} lang={lang} dd={ddLimits} />
        <p className="text-xs text-muted-foreground">{t.navNote}</p>
      </Section>

      {d.strategies && <DeskSection d={d} lang={lang} />}

      <Section title={t.sheetTitle}>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
          <Tile label={t.owner} value={mill(s.equity)} sub={t.ownerSub} />
          <Tile label={t.assets} value={mill(s.total_assets)} sub={s.coverage != null && s.coverage < 1 ? `coverage ${pct(s.coverage, 0)}` : undefined} />
          <Tile label={t.debt} value={mill(s.total_debt)} className={s.total_debt ? "text-loss" : ""} />
          <Tile label={t.dta} value={pct(s.debt_to_assets)} sub={`≤ ${pct(Number(d.limits.max_debt_to_assets ?? 0.4), 0)}`}
            className={s.debt_to_assets != null && s.debt_to_assets > Number(d.limits.max_debt_to_assets ?? 0.4) ? "text-loss" : ""} />
          <Tile label={t.reserve} value={mill(d.firm.reserve_assets)} sub={`${pct(d.firm.reserve_share)} ${t.reserveSub}`} />
          <Tile label={t.var} value={mill(s.var95_vnd)} sub={d.risk.firm_var.var_pct != null ? `${pct(d.risk.firm_var.var_pct, 2)} · ${t.firm}` : d.risk.firm_var.reason} />
        </div>
        {d.reasons.length > 0 && (
          <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs">{d.reasons.join(" · ")}</p>
        )}
        <div className="grid gap-4 xl:grid-cols-5">
          <div className="xl:col-span-3"><SheetTable d={d} lang={lang} /></div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 xl:col-span-2 xl:grid-cols-1 2xl:grid-cols-1">
            <Donut title={t.byRole} data={d.allocation.by_role} names={{ trading: t.trading, reserve: t.reserve }} />
            <Donut title={t.byClass} data={d.allocation.by_class} names={cn_} caps={d.allocation.caps} capLabel={t.cap} />
            <Donut title={t.byLiq} data={d.allocation.by_liquidity} order={["<=1d", "<=30d", "<=1y", ">1y", "unknown"]} />
          </div>
        </div>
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
          {(["trading", "reserve"] as const).flatMap((role) => {
            const rows = d.assets.filter((a) => (a.role === "trading") === (role === "trading"));
            if (!rows.length) return [];
            return [
              <TableRow key={`h-${role}`} className="bg-muted/30 hover:bg-muted/30">
                <TableCell colSpan={3} className="py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {role === "trading" ? t.trading : t.reserveGroup}
                </TableCell>
              </TableRow>,
              ...rows.map((a) => (
            <TableRow key={a.id}>
              <TableCell className="whitespace-normal">
                <div className="font-medium">{a.name} {a.status !== "OK" && <StatusBadge s={a.status} />}</div>
                <div className="text-xs text-muted-foreground">{a.valued_on ?? "–"} · {a.source}{a.note ? ` · ${a.note}` : ""}</div>
              </TableCell>
              <TableCell>{names[a.cls] ?? a.cls}</TableCell>
              <TableCell className="text-right tabular-nums">{money(a.value_vnd)}</TableCell>
            </TableRow>
              )),
            ];
          })}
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
            <TableCell colSpan={2}>{t.owner}</TableCell>
            <TableCell className="text-right tabular-nums">{money(d.summary.equity)}</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>
  );
}

function Donut({ title, data, names, caps, capLabel, order, amounts = true }: {
  title: string; data: Record<string, number>; names?: Record<string, string>; caps?: Record<string, number>; capLabel?: string; order?: string[]; amounts?: boolean;
}) {
  const val = (k: string) => data[k] ?? 0;
  const keys = (order ? order.filter((k) => k in data) : Object.keys(data).sort((a, b) => val(b) - val(a))).filter((k) => val(k) > 0);
  const total = keys.reduce((s, k) => s + val(k), 0);
  if (!total) return null;
  const color = (i: number) => PALETTE[i % PALETTE.length] ?? "#64748b";
  const R = 42, r = 26, C = 50;
  let acc = 0;
  const arcs = keys.map((k, i) => {
    const f0 = acc / total;
    acc += val(k);
    const f1 = acc / total;
    if (f1 - f0 >= 0.9999) {
      return <path key={k} d={`M${C} ${C - R}A${R} ${R} 0 1 1 ${C - 0.01} ${C - R}Z M${C} ${C - r}A${r} ${r} 0 1 0 ${C + 0.01} ${C - r}Z`} fill={color(i)} fillRule="evenodd" />;
    }
    const pt = (f: number, rad: number) => [C + rad * Math.sin(2 * Math.PI * f), C - rad * Math.cos(2 * Math.PI * f)];
    const [x0, y0] = pt(f0, R), [x1, y1] = pt(f1, R), [x2, y2] = pt(f1, r), [x3, y3] = pt(f0, r);
    const big = f1 - f0 > 0.5 ? 1 : 0;
    return (
      <path key={k} fill={color(i)} d={`M${x0} ${y0}A${R} ${R} 0 ${big} 1 ${x1} ${y1}L${x2} ${y2}A${r} ${r} 0 ${big} 0 ${x3} ${y3}Z`}>
        <title>{`${names?.[k] ?? k}: ${pct(val(k) / total)}`}</title>
      </path>
    );
  });
  const top = keys[0];
  return (
    <div className="flex items-center gap-3">
      <svg viewBox="0 0 100 100" className="h-28 w-28 shrink-0">
        {arcs}
        <text x={C} y={C - 2} textAnchor="middle" fontSize={12} fontWeight={600} fill="currentColor">{top ? pct(val(top) / total, 0) : ""}</text>
        <text x={C} y={C + 10} textAnchor="middle" fontSize={7} fill="currentColor" opacity={0.6}>{top ? (names?.[top] ?? top) : ""}</text>
      </svg>
      <div className="min-w-0 space-y-1 text-xs">
        <div className="font-medium text-muted-foreground">{title}</div>
        {keys.map((k, i) => {
          const cap = caps?.[k];
          const share = val(k) / total;
          return (
            <div key={k} className="flex items-center gap-1.5 tabular-nums">
              <span className="inline-block h-2 w-2 shrink-0 rounded-sm" style={{ background: color(i) }} />
              <span className="truncate">{names?.[k] ?? k}</span>
              <span className="ml-auto pl-2">{pct(share)}</span>
              {amounts && <span className="w-14 text-right text-muted-foreground">{mill(val(k))}</span>}
              {cap != null && cap < 1 ? <span className={cn("text-muted-foreground", share > cap && "text-loss")}>({capLabel} {pct(cap, 0)})</span> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Spark({ curve, w = 90, h = 22 }: { curve: [string, number][]; w?: number; h?: number }) {
  if (curve.length < 2) return null;
  const ys = [0, ...curve.map((c) => c[1])];
  const lo = Math.min(...ys), hi = Math.max(...ys);
  const x = (i: number) => (i / (curve.length - 1)) * w;
  const y = (v: number) => h - 2 - ((v - lo) / Math.max(1, hi - lo)) * (h - 4);
  const end = curve[curve.length - 1]?.[1] ?? 0;
  return (
    <svg width={w} height={h} className="inline-block align-middle">
      <line x1={0} x2={w} y1={y(0)} y2={y(0)} stroke="currentColor" strokeOpacity={0.2} />
      <path d={curve.map((c, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(c[1]).toFixed(1)}`).join("")} fill="none" stroke={end >= 0 ? "#10b981" : "#ef4444"} strokeWidth={1.4} />
    </svg>
  );
}

function MultiLine({ series, total }: { series: { name: string; curve: [string, number][]; color: string }[]; total?: [string, number][] }) {
  const all = [...series.flatMap((s) => s.curve), ...(total ?? [])];
  if (all.length < 2) return null;
  const dates = Array.from(new Set(all.map((c) => c[0]))).sort();
  const xi = new Map(dates.map((x, i) => [x, i]));
  const ys = [0, ...all.map((c) => c[1])];
  const lo = Math.min(...ys), hi = Math.max(...ys);
  const W = 640, H = 200, PL = 46, PR = 8;
  const x = (k: string) => PL + ((xi.get(k) ?? 0) / Math.max(1, dates.length - 1)) * (W - PL - PR);
  const y = (v: number) => 8 + (1 - (v - lo) / Math.max(1, hi - lo)) * (H - 26);
  // carry each strategy's cumulative P&L forward across sessions it did not trade
  const path = (curve: [string, number][]) => {
    const m = new Map(curve);
    let v = 0, started = false;
    return dates.map((dt) => {
      if (m.has(dt)) { v = m.get(dt) ?? v; started = true; }
      return started ? `${dt}|${v}` : null;
    }).filter(Boolean).map((p, i) => {
      const [dt, val] = (p as string).split("|");
      return `${i ? "L" : "M"}${x(dt ?? "").toFixed(1)},${y(Number(val)).toFixed(1)}`;
    }).join("");
  };
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full">
        {[lo, 0, hi].map((v) => (
          <g key={`m${v}`}>
            <line x1={PL} x2={W - PR} y1={y(v)} y2={y(v)} stroke="currentColor" strokeOpacity={v === 0 ? 0.3 : 0.08} />
            <text x={PL - 4} y={y(v) + 3} fontSize={10} textAnchor="end" fill="currentColor" opacity={0.6}>{mill(v)}</text>
          </g>
        ))}
        {total && <path d={path(total)} fill="none" stroke="currentColor" strokeOpacity={0.5} strokeWidth={1.4} strokeDasharray="4 3" />}
        {series.map((sr) => <path key={sr.name} d={path(sr.curve)} fill="none" stroke={sr.color} strokeWidth={1.8} />)}
        <text x={PL} y={H - 4} fontSize={10} fill="currentColor" opacity={0.6}>{dates[0]}</text>
        <text x={W - PR} y={H - 4} fontSize={10} textAnchor="end" fill="currentColor" opacity={0.6}>{dates[dates.length - 1]}</text>
      </svg>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {series.map((sr) => (
          <span key={sr.name} className="inline-flex items-center gap-1"><span className="inline-block h-2 w-3 rounded-sm" style={{ background: sr.color }} />{sr.name}</span>
        ))}
        {total && <span className="inline-flex items-center gap-1 text-muted-foreground"><span className="inline-block w-3 border-t border-dashed border-current" />desk</span>}
      </div>
    </div>
  );
}

function DeskSection({ d, lang }: { d: Doc; lang: Lang }) {
  const t = T[lang];
  const k = d.strategies as Desk;
  const color = (i: number) => PALETTE[i % PALETTE.length] ?? "#64748b";
  const book = k.rows.filter((r) => r.in_book);
  const weights: Record<string, number> = {};
  for (const r of book) weights[r.strategy] = r.weight_pct ?? 0;
  const lived = k.rows.filter((r) => r.live);
  const groups: [string, StratRow[]][] = [
    [t.grpBook, book],
    [t.grpLive, k.rows.filter((r) => !r.in_book && r.live)],
    [t.grpCand, k.rows.filter((r) => !r.in_book && !r.live && r.status.toUpperCase().includes("CANDIDATE"))],
    [t.grpPaper, k.rows.filter((r) => !r.in_book && !r.live && !r.status.toUpperCase().includes("CANDIDATE"))],
  ];
  const acct = d.firm.cum_pnl;
  const PerfCells = ({ p, live }: { p: Perf | null; live: boolean }) =>
    p ? (
      <>
        <TableCell className={cn("text-right tabular-nums font-medium", tone(p.net))}>{mill(p.net)}</TableCell>
        <TableCell className="text-right tabular-nums">{p.sessions}</TableCell>
        {live && <TableCell className="text-right tabular-nums">{pct(p.hit, 0)}</TableCell>}
        {live && <TableCell className="text-right tabular-nums text-loss">{mill(p.max_dd)}</TableCell>}
        {live && <TableCell className="text-right tabular-nums">{num(p.sharpe)}</TableCell>}
        <TableCell className={cn("text-right tabular-nums", tone(live ? p.last20 : p.last30d))}>{mill(live ? p.last20 : p.last30d)}</TableCell>
        <TableCell><Spark curve={p.curve} /></TableCell>
      </>
    ) : (
      <TableCell colSpan={live ? 7 : 4} className="text-center text-xs text-muted-foreground">{t.noTrades}</TableCell>
    );
  return (
    <Section title={t.desk}>
      <p className="text-xs text-muted-foreground">{t.deskSub}</p>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-3">
          <Donut title={t.alloc2} data={weights} amounts={false} />
          {k.live_total != null && (
            <div className="rounded-lg border bg-muted/30 p-3 text-xs">
              <div className="text-muted-foreground">{t.recon}</div>
              <div className="mt-1 text-lg font-semibold tabular-nums">{mill(k.live_total)}</div>
              <div className="text-muted-foreground">
                {t.reconOf} {mill(acct)}{acct != null ? ` · Δ ${mill(k.live_total - acct)}` : ""}
              </div>
            </div>
          )}
          {k.notes.length > 0 && <p className="text-xs text-muted-foreground">{k.notes.join(" · ")}</p>}
        </div>
        <div className="xl:col-span-2">
          <div className="mb-1 text-xs font-medium text-muted-foreground">{t.liveCum}</div>
          <MultiLine series={lived.map((r, i) => ({ name: r.strategy, curve: r.live?.curve ?? [], color: color(i) }))} total={k.live_curve} />
        </div>
      </div>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead rowSpan={2}>{t.strat}</TableHead>
              <TableHead rowSpan={2} className="text-right">{t.weight}</TableHead>
              <TableHead rowSpan={2} className="text-right">{t.stop}</TableHead>
              <TableHead colSpan={7} className="border-l text-center">{t.live}</TableHead>
              <TableHead colSpan={4} className="border-l text-center">{t.paperCol}</TableHead>
            </TableRow>
            <TableRow>
              <TableHead className="border-l text-right">Net</TableHead>
              <TableHead className="text-right">{t.sess}</TableHead>
              <TableHead className="text-right">{t.hit}</TableHead>
              <TableHead className="text-right">{t.maxdd}</TableHead>
              <TableHead className="text-right">Sharpe</TableHead>
              <TableHead className="text-right">{t.l20}</TableHead>
              <TableHead />
              <TableHead className="border-l text-right">Net</TableHead>
              <TableHead className="text-right">{t.sess}</TableHead>
              <TableHead className="text-right">{t.d30}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.flatMap(([label, rows]) => rows.length === 0 ? [] : [
              <TableRow key={`g-${label}`} className="bg-muted/30 hover:bg-muted/30">
                <TableCell colSpan={14} className="py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label} · {rows.length}</TableCell>
              </TableRow>,
              ...rows.map((r) => (
                <TableRow key={r.strategy}>
                  <TableCell className="whitespace-normal">
                    <div className="font-medium">{r.strategy}</div>
                    <div className="text-[10px] uppercase text-muted-foreground">{r.status}</div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{r.weight_pct == null ? "–" : `${r.weight_pct}%`}</TableCell>
                  <TableCell className="text-right tabular-nums">{mill(r.session_stop_vnd)}</TableCell>
                  <PerfCells p={r.live} live />
                  <PerfCells p={r.paper} live={false} />
                </TableRow>
              )),
            ])}
          </TableBody>
        </Table>
      </div>
      {k.basis && <p className="text-xs text-muted-foreground">{k.basis}</p>}
    </Section>
  );
}

function FirmHero({ d, lang, dd }: { d: Doc; lang: Lang; dd: { soft: number; hard: number } }) {
  const t = T[lang];
  const f = d.firm;
  const ddUse = f.current_dd != null ? Math.min(1, -f.current_dd / dd.hard) : null;
  return (
    <Card className="border-primary/40">
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-semibold text-foreground">{t.firmTitle}</CardTitle>
        <p className="text-xs text-muted-foreground">
          {t.firmSub} {f.since ? `${t.since} ${f.since} · ${f.sessions} ${t.sessions}` : ""}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-7">
          <Tile label={t.tEquity} value={mill(f.equity)} sub={`${t.contributed} ${mill(f.net_contributed)}`} />
          <Tile label={t.cumPnl} value={mill(f.cum_pnl)} className={tone(f.cum_pnl)} />
          <Tile label={t.twr} value={pct(f.twr)} className={tone(f.twr)} />
          <Tile label="Sharpe" value={num(f.sharpe)} sub={`Sortino ${num(f.sortino)}`} />
          <Tile label="Max DD" value={pct(f.max_dd)} className="text-loss" />
          <Tile label={t.curDd} value={pct(f.current_dd)} sub={`${t.deGear} ${pct(dd.soft, 0)} · ${t.halt} ${pct(dd.hard, 0)}`} className={tone(f.current_dd)} />
          <Tile label="VaR 95 (1d)" value={mill(f.var95_vnd)} sub={pct(f.var95, 2)} />
        </div>
        {ddUse != null && (
          <div>
            <div className="relative h-2 w-full overflow-hidden rounded bg-muted">
              <div className={cn("h-full", -(f.current_dd ?? 0) >= dd.soft ? "bg-loss" : "bg-primary")} style={{ width: `${ddUse * 100}%` }} />
              <div className="absolute top-0 h-full w-px bg-amber-500" style={{ left: `${(dd.soft / dd.hard) * 100}%` }} />
            </div>
            <div className="relative mt-1 h-3 text-[10px] text-muted-foreground">
              <span className="absolute left-0">0%</span>
              <span className="absolute -translate-x-1/2" style={{ left: `${(dd.soft / dd.hard) * 100}%` }}>{t.deGear} {pct(dd.soft, 0)}</span>
              <span className="absolute right-0">{t.halt} {pct(dd.hard, 0)}</span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function NavChart({ d, lang, dd }: { d: Doc; lang: Lang; dd: { soft: number; hard: number } }) {
  const t = T[lang];
  const [mode, setMode] = useState<"pnl" | "twr" | "equity">("pnl");
  const pts = d.history.book;
  if (pts.length < 2) return <p className="text-sm text-muted-foreground">Not enough history yet.</p>;
  const W = 900, H1 = 200, H2 = 90, PL = 48, PR = 12;
  const val = (i: number) =>
    mode === "pnl" ? (pts[i]?.cum_pnl ?? 0) : mode === "twr" ? (d.history.book_index[i] ?? 1) - 1 : (pts[i]?.equity ?? 0);
  const ys = pts.map((_, i) => val(i));
  let lo = Math.min(...ys), hi = Math.max(...ys);
  if (mode !== "equity") { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  const x = (i: number) => PL + (i / (pts.length - 1)) * (W - PL - PR);
  const y = (v: number) => 8 + (1 - (v - lo) / Math.max(1e-9, hi - lo)) * (H1 - 24);
  const fmtY = (v: number) => (mode === "twr" ? `${(v * 100).toFixed(0)}%` : mill(v));
  const line = pts.map((_, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(val(i)).toFixed(1)}`).join("");
  const base = mode === "equity" ? lo : 0;
  const area = `${line}L${x(pts.length - 1)},${y(base)}L${x(0)},${y(base)}Z`;
  const dds = pts.map((p) => p.drawdown ?? 0);
  const ddLo = Math.min(-dd.hard * 1.05, ...dds);
  const y2 = (v: number) => 6 + (v / ddLo) * (H2 - 18);
  const ddLine = dds.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y2(v).toFixed(1)}`).join("");
  const ddArea = `${ddLine}L${x(pts.length - 1)},${y2(0)}L${x(0)},${y2(0)}Z`;
  const last = pts[pts.length - 1];
  return (
    <div className="w-full overflow-hidden">
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <div className="flex w-fit overflow-hidden rounded-md border text-xs">
          {([["pnl", t.cumPnl], ["twr", t.twr], ["equity", t.tEquity]] as const).map(([m, l]) => (
            <button key={m} onClick={() => setMode(m)} className={cn("px-2 py-1", mode === m ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>{l}</button>
          ))}
        </div>
        <span className={cn("text-sm font-semibold tabular-nums", tone(val(pts.length - 1)))}>{fmtY(val(pts.length - 1))}</span>
        <span className="text-xs text-muted-foreground">{last?.as_of}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H1 + H2 + 10}`} className="h-auto w-full">
        <defs>
          <linearGradient id="pf-eq" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#3b82f6" stopOpacity={0.35} />
            <stop offset="100%" stopColor="#3b82f6" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        {[lo, (lo + hi) / 2, hi].map((v) => (
          <g key={`g${v}`}>
            <line x1={PL} x2={W - PR} y1={y(v)} y2={y(v)} stroke="currentColor" strokeOpacity={0.08} />
            <text x={PL - 4} y={y(v) + 3} fontSize={10} textAnchor="end" fill="currentColor" opacity={0.6}>{fmtY(v)}</text>
          </g>
        ))}
        {mode !== "equity" && <line x1={PL} x2={W - PR} y1={y(0)} y2={y(0)} stroke="currentColor" strokeOpacity={0.3} />}
        <path d={area} fill="url(#pf-eq)" />
        <path d={line} fill="none" stroke="#3b82f6" strokeWidth={1.8} />
        {mode === "equity" && pts.map((p, i) => p.flow ? (
          <circle key={p.as_of} cx={x(i)} cy={y(p.equity)} r={3.5} fill={p.flow > 0 ? "#10b981" : "#ef4444"}>
            <title>{`${p.as_of} flow ${money(p.flow)}`}</title>
          </circle>
        ) : null)}
        <g transform={`translate(0 ${H1 + 4})`}>
          <text x={PL} y={-2} fontSize={10} fill="currentColor" opacity={0.6}>{t.ddPanel}</text>
          {[0, -dd.soft, -dd.hard].map((v) => (
            <g key={`d${v}`}>
              <line x1={PL} x2={W - PR} y1={y2(v)} y2={y2(v)} stroke={v === 0 ? "currentColor" : v === -dd.soft ? "#f59e0b" : "#ef4444"} strokeOpacity={v === 0 ? 0.25 : 0.6} strokeDasharray={v === 0 ? "" : "4 3"} />
              <text x={PL - 4} y={y2(v) + 3} fontSize={10} textAnchor="end" fill="currentColor" opacity={0.6}>{`${(v * 100).toFixed(0)}%`}</text>
            </g>
          ))}
          <path d={ddArea} fill="#ef4444" fillOpacity={0.25} />
          <path d={ddLine} fill="none" stroke="#ef4444" strokeWidth={1.2} />
          <text x={PL} y={H2 + 2} fontSize={10} fill="currentColor" opacity={0.6}>{pts[0]?.as_of}</text>
          <text x={W - PR} y={H2 + 2} fontSize={10} textAnchor="end" fill="currentColor" opacity={0.6}>{last?.as_of}</text>
        </g>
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
