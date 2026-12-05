"use client";

/**
 * LOCAL PATCH (FinCAS): playbooks as a strategy desk.
 *
 * Upstream draws a playbook as a description, a rule checklist and a rule-adherence report.
 * FinCAS sleeves are systematic: there is no discretionary rule to grade a trade against, so
 * the adherence report is replaced by what an operator needs to promote, demote or manage a
 * strategy -- its live and paper records side by side, per contract, its forward test's
 * progress against the evidence it was frozen on, its risk terms and its flags.
 *
 * The numbers are not computed here. The FinCAS journal sync writes them to
 * `/strategies.json` from the journal's own trades on every run (libs/journalexport/board.py),
 * so the page only draws them. A playbook the board does not know (one made by hand) keeps
 * the upstream look: description and rules.
 *
 * Every card and table row opens the playbook's detail page (`/playbooks/[id]`), keeping the
 * account selection.
 */
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { ChevronRight, ExternalLink, GitCompare, Plus, Trash2 } from "lucide-react";
import { FilterBar } from "@/components/filter-bar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { postJson, useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";

interface Playbook {
  id: string;
  name: string;
  description: string;
  rules: string[];
  tradeCount: number;
}

interface SideStats {
  trades: number;
  won: number;
  net: number;
  per_contract: number | null;
  last20_per_contract: number | null;
  last20_n: number;
  last: string;
  currency: string;
}

/** One part of a strategy's replay history (libs/journalexport/replay.py `eras`). */
interface Era {
  from: string;
  to: string;
  sessions: number;
  traded: number;
  net: number;
  per_traded: number;
  won: number;
  t: number | null;
  months: number;
  months_positive: number;
}

interface Strategy {
  status: string;
  description: string;
  rules: string[];
  live: SideStats | null;
  paper: SideStats | null;
  other: SideStats | null;
  replay: SideStats | null;
  consistency: {
    last60: number;
    last250: number;
    t250: number | null;
    months_positive: number | null;
    consistent: boolean;
    why_not: string[];
  } | null;
  eras?: { split: string; before: Era | null; after: Era | null } | null;
  frozen: {
    id: string;
    frozen: string;
    spec: string;
    in_sample: Record<string, string | number>;
    min_forward_trades: number | null;
    pass: string | null;
    reject: string | null;
  } | null;
  forward: { trades: number; min: number } | null;
  risk: {
    weight_pct?: number;
    session_loss_stop_vnd?: number;
    overlays?: { type: string; [k: string]: unknown }[];
  };
  flags: string[];
  last: string | null;
}

interface Board {
  generated_at: string;
  basis: string;
  era_split?: string;
  strategies: Record<string, Strategy>;
}

/** Display groups, in the order an operator reads them. */
const GROUPS: { key: string; label: string; statuses: string[] }[] = [
  { key: "book", label: "In the book", statuses: ["IN THE BOOK", "BOOK, UNFUNDED"] },
  { key: "candidates", label: "Live candidates", statuses: ["LIVE CANDIDATE"] },
  { key: "forward", label: "Forward tests", statuses: ["PAPER FORWARD TEST"] },
  { key: "paper", label: "Paper & shadows", statuses: ["PAPER SHADOW", "PAPER, ACTIVE", "ULT BOOK"] },
  { key: "other", label: "Other desks", statuses: ["CLAUDE DESK", "POLYMARKET", "LIVE DEALS"] },
  { key: "history", label: "History", statuses: ["RETIRED", "NOT RUN"] },
];
const groupOf = (status: string | undefined) =>
  GROUPS.find((g) => status && g.statuses.includes(status))?.key ?? "custom";

const num = (v: number | null | undefined) =>
  v == null ? "–" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const tone = (v: number | null | undefined) =>
  v == null || v === 0 ? "" : v > 0 ? "text-profit" : "text-loss";
const pct = (v: number) => `${Math.round(v * 100)}%`;
/** The description without its status tag, which the badge already shows. */
const bodyOf = (s: Strategy | undefined, fallback: string) =>
  (s?.description ?? fallback).replace(/^[A-Z ,]+ · /, "");

/** A link to a playbook's detail page that keeps the selected accounts. */
function DetailLink({ id, className, children }: { id: string; className?: string; children: React.ReactNode }) {
  const params = useSearchParams();
  const acc = params.get("accounts");
  return (
    <Link className={className} href={`/playbooks/${encodeURIComponent(id)}${acc ? `?accounts=${encodeURIComponent(acc)}` : ""}`}>
      {children}
    </Link>
  );
}

export default function PlaybooksPage() {
  return (
    <Suspense>
      <Playbooks />
    </Suspense>
  );
}

function Playbooks() {
  const { data, refresh } = useApi<{ playbooks: Playbook[] }>("/api/playbooks");
  const { data: board } = useApi<Board>("/strategies.json");
  const params = useSearchParams();
  const [group, setGroup] = useState("all");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [rules, setRules] = useState("");

  const rows = useMemo(
    () =>
      (data?.playbooks ?? []).map((p) => ({ playbook: p, strategy: board?.strategies[p.name] })),
    [data, board],
  );
  const visible = rows.filter((r) => group === "all" || groupOf(r.strategy?.status) === group);
  const counts = Object.fromEntries(
    GROUPS.map((g) => [g.key, rows.filter((r) => groupOf(r.strategy?.status) === g.key).length]),
  );

  const create = async () => {
    await postJson("/api/playbooks", {
      name,
      description,
      rules: rules
        .split("\n")
        .map((rule) => rule.trim())
        .filter(Boolean),
    });
    setOpen(false);
    setName("");
    setDescription("");
    setRules("");
    refresh();
  };
  const remove = async (playbook: Playbook) => {
    if (confirm(`Delete "${playbook.name}"? Trades keep their data, just lose the link.`)) {
      await postJson(`/api/playbooks/${playbook.id}`, undefined, "DELETE");
      refresh();
    }
  };

  return (
    <div>
      <FilterBar
        title="Playbooks"
        actions={
          <div className="flex items-center gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href={`/playbooks/compare${params.get("accounts") ? `?accounts=${encodeURIComponent(params.get("accounts")!)}` : ""}`}>
                <GitCompare />
                Compare
              </Link>
            </Button>
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus />
              New playbook
            </Button>
          </div>
        }
      />
      <Tabs defaultValue="cards" className="p-4">
        <div className="flex flex-wrap items-center gap-2">
          <TabsList>
            <TabsTrigger value="cards">Cards</TabsTrigger>
            <TabsTrigger value="table">Table</TabsTrigger>
            <TabsTrigger value="eras">Two eras</TabsTrigger>
          </TabsList>
          <div className="flex flex-wrap gap-1">
            {[{ key: "all", label: "All" }, ...GROUPS].map((g) => (
              <Button
                key={g.key}
                size="sm"
                variant={group === g.key ? "secondary" : "ghost"}
                className="h-8"
                onClick={() => setGroup(g.key)}
              >
                {g.label}
                <span className="text-muted-foreground tabular-nums">
                  {g.key === "all" ? rows.length : counts[g.key] ?? 0}
                </span>
              </Button>
            ))}
          </div>
          <p className="ml-auto text-xs text-muted-foreground">
            {board
              ? `Stats ${board.generated_at} · journal P&L before fees · per contract = net ÷ contracts`
              : "Stats load from the FinCAS strategy board"}
            {" · "}
            <a className="inline-flex items-center gap-1 underline" href="/strategies.html" target="_blank">
              board <ExternalLink className="h-3 w-3" />
            </a>
          </p>
        </div>

        <TabsContent value="cards">
          {GROUPS.concat([{ key: "custom", label: "Your playbooks", statuses: [] }]).map((g) => {
            const items = visible.filter((r) => groupOf(r.strategy?.status) === g.key);
            if (!items.length) return null;
            return (
              <section key={g.key} className="mt-4">
                <h2 className="mb-2 text-sm font-semibold text-muted-foreground">
                  {g.label} <span className="tabular-nums">({items.length})</span>
                </h2>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {items.map(({ playbook, strategy }) => (
                    <StrategyCard
                      key={playbook.id}
                      playbook={playbook}
                      strategy={strategy}
                      onDelete={() => remove(playbook)}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </TabsContent>

        <TabsContent value="table">
          <BoardTable rows={visible} />
        </TabsContent>

        <TabsContent value="eras">
          <EraTable rows={visible} split={board?.era_split} />
        </TabsContent>
      </Tabs>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New playbook</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Name (e.g. Opening range breakout)"
            />
            <Input
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="One-line description"
            />
            <Textarea
              value={rules}
              onChange={(event) => setRules(event.target.value)}
              placeholder={"How it trades, one line each:\nOpening range 09:00-09:30\nFlat at 14:30"}
              className="min-h-32"
            />
            <Button onClick={create} disabled={!name}>
              Create
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function StrategyCard({
  playbook,
  strategy,
  onDelete,
}: {
  playbook: Playbook;
  strategy: Strategy | undefined;
  onDelete: () => void;
}) {
  const s = strategy;
  const sides = s
    ? ([
        ["Live", s.live],
        ["Paper", s.paper],
        ["Replay", s.replay],
        ["Record", s.other],
      ] as const).filter(([, v]) => v)
    : [];
  return (
    <Card className="flex flex-col">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 space-y-0">
        <div className="min-w-0 space-y-1">
          <CardTitle className="truncate text-base font-semibold text-foreground">
            <DetailLink id={playbook.id} className="hover:underline">
              {playbook.name}
            </DetailLink>
          </CardTitle>
          {s && (
            <Badge
              variant={s.status === "IN THE BOOK" ? "default" : s.status === "LIVE CANDIDATE" ? "outline" : "secondary"}
              className={s.status === "LIVE CANDIDATE" ? "border-primary text-primary" : undefined}
            >
              {s.status}
            </Badge>
          )}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <span className="text-xs text-muted-foreground tabular-nums">{playbook.tradeCount} trades</span>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-muted-foreground hover:text-destructive"
            onClick={onDelete}
          >
            <Trash2 />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3">
        <p className="text-sm text-muted-foreground">{bodyOf(s, playbook.description)}</p>

        {sides.length > 0 && (
          <div className={cn("grid gap-2", sides.length > 1 && "grid-cols-2", sides.length > 2 && "xl:grid-cols-3")}>
            {sides.map(([label, v]) => (
              <SidePanel key={label} label={label} side={v!} />
            ))}
          </div>
        )}

        {s?.consistency && <ConsistencyLine c={s.consistency} />}

        {s?.eras && (s.eras.before || s.eras.after) && <EraPanels eras={s.eras} />}

        {s?.forward && <ForwardPanel strategy={s} />}

        {s && (s.risk.weight_pct != null || s.risk.overlays?.length) && (
          <div className="flex flex-wrap gap-1">
            {s.risk.weight_pct != null && <Badge variant="outline">weight {s.risk.weight_pct}%</Badge>}
            {s.risk.overlays?.map((o, i) => (
              <Badge key={i} variant="outline">
                overlay {o.type}
              </Badge>
            ))}
          </div>
        )}

        {s && s.flags.length > 0 && (
          <div className="flex flex-col gap-1">
            {s.flags.map((f) => (
              <span
                key={f}
                className="rounded-md bg-amber-500/15 px-2 py-1 text-xs text-amber-700 dark:text-amber-300"
              >
                {f}
              </span>
            ))}
          </div>
        )}

        {(s?.rules ?? playbook.rules).length > 0 && (
          <details className="mt-auto text-sm">
            <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
              How it trades ({(s?.rules ?? playbook.rules).length})
            </summary>
            <ol className="mt-2 space-y-1">
              {(s?.rules ?? playbook.rules).map((rule, i) => (
                <li key={i} className="flex min-w-0 gap-2 break-words">
                  <span className="text-muted-foreground tabular-nums">{i + 1}.</span>
                  {rule}
                </li>
              ))}
            </ol>
          </details>
        )}
        <DetailLink
          id={playbook.id}
          className={cn(
            "inline-flex items-center gap-1 self-start text-xs font-medium text-primary hover:underline",
            (s?.rules ?? playbook.rules).length === 0 && "mt-auto",
          )}
        >
          Open strategy dashboard <ChevronRight className="h-3 w-3" />
        </DetailLink>
      </CardContent>
    </Card>
  );
}

function SidePanel({ label, side }: { label: string; side: SideStats }) {
  return (
    <div className="rounded-lg border bg-muted/30 p-2">
      <div className="flex items-baseline justify-between text-xs text-muted-foreground">
        <span className="font-medium">{label}</span>
        <span className="tabular-nums">
          {side.trades} trades · {pct(side.won)} won
        </span>
      </div>
      <div className={cn("mt-1 text-lg font-semibold tabular-nums", tone(side.net))}>
        {num(side.net)} <span className="text-xs font-normal text-muted-foreground">{side.currency}</span>
      </div>
      <dl className="mt-1 grid grid-cols-2 gap-x-2 text-xs">
        <dt className="text-muted-foreground">per contract</dt>
        <dd className={cn("text-right tabular-nums", tone(side.per_contract))}>{num(side.per_contract)}</dd>
        <dt className="text-muted-foreground">last {side.last20_n} / ct</dt>
        <dd className={cn("text-right tabular-nums", tone(side.last20_per_contract))}>
          {num(side.last20_per_contract)}
        </dd>
        <dt className="text-muted-foreground">last trade</dt>
        <dd className="text-right tabular-nums">{side.last}</dd>
      </dl>
    </div>
  );
}

function ForwardPanel({ strategy }: { strategy: Strategy }) {
  const f = strategy.forward!;
  const z = strategy.frozen;
  const share = Math.min(1, f.trades / f.min);
  const ev = z?.in_sample ?? {};
  return (
    <div className="rounded-lg border p-2 text-xs">
      <div className="flex justify-between text-muted-foreground">
        <span className="font-medium">Forward test {z?.id}</span>
        <span className="tabular-nums">
          {f.trades} of {f.min} trades
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary" style={{ width: `${share * 100}%` }} />
      </div>
      <p className="mt-1 text-muted-foreground">
        Frozen {z?.frozen} on{" "}
        {["trades", "mean_net_bp", "t"]
          .filter((k) => ev[k] != null)
          .map((k) => `${k.replace(/_/g, " ")} ${ev[k]}`)
          .join(", ") || "its spec"}
        {z?.pass ? ` · pass: ${z.pass}` : ""}
      </p>
    </div>
  );
}

type SortKey = "name" | "live" | "paper" | "liveCt" | "paperCt" | "replay250";

function BoardTable({ rows }: { rows: { playbook: Playbook; strategy: Strategy | undefined }[] }) {
  const [sort, setSort] = useState<SortKey>("live");
  const value = (r: (typeof rows)[number]): number | string => {
    const s = r.strategy;
    switch (sort) {
      case "name":
        return r.playbook.name;
      case "live":
        return s?.live?.net ?? -Infinity;
      case "paper":
        return s?.paper?.net ?? -Infinity;
      case "liveCt":
        return s?.live?.per_contract ?? -Infinity;
      case "paperCt":
        return s?.paper?.per_contract ?? -Infinity;
      case "replay250":
        return s?.consistency?.last250 ?? -Infinity;
    }
  };
  const sorted = [...rows]
    .filter((r) => r.strategy && (r.strategy.live || r.strategy.paper || r.strategy.other || r.strategy.replay || r.strategy.consistency))
    .sort((a, b) => {
      const x = value(a),
        y = value(b);
      return typeof x === "string" ? x.localeCompare(y as string) : (y as number) - (x as number);
    });
  const head = (key: SortKey, label: string) => (
    <TableHead
      className={cn("cursor-pointer whitespace-nowrap text-right", sort === key && "text-foreground")}
      onClick={() => setSort(key)}
    >
      {label}
      {sort === key ? " ↓" : ""}
    </TableHead>
  );
  const cells = (v: SideStats | null) =>
    v ? (
      <>
        <TableCell className="text-right tabular-nums">{v.trades}</TableCell>
        <TableCell className="text-right tabular-nums">{pct(v.won)}</TableCell>
        <TableCell className={cn("text-right tabular-nums", tone(v.net))}>{num(v.net)}</TableCell>
        <TableCell className={cn("text-right tabular-nums", tone(v.per_contract))}>{num(v.per_contract)}</TableCell>
        <TableCell className={cn("text-right tabular-nums", tone(v.last20_per_contract))}>
          {num(v.last20_per_contract)}
        </TableCell>
      </>
    ) : (
      <TableCell colSpan={5} className="text-center text-muted-foreground">
        –
      </TableCell>
    );
  return (
    <Card className="mt-3">
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="cursor-pointer" onClick={() => setSort("name")}>
                Strategy{sort === "name" ? " ↓" : ""}
              </TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Live trades</TableHead>
              <TableHead className="text-right">won</TableHead>
              {head("live", "net")}
              {head("liveCt", "/ contract")}
              <TableHead className="text-right whitespace-nowrap">last 20 / ct</TableHead>
              <TableHead className="text-right">Paper trades</TableHead>
              <TableHead className="text-right">won</TableHead>
              {head("paper", "net")}
              {head("paperCt", "/ contract")}
              <TableHead className="text-right whitespace-nowrap">last 20 / ct</TableHead>
              <TableHead className="text-right whitespace-nowrap">Replay / ct</TableHead>
              {head("replay250", "Replay last 250")}
              <TableHead>Forward</TableHead>
              <TableHead>Flags</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map(({ playbook, strategy: s }) => (
              <TableRow key={playbook.id}>
                <TableCell className="whitespace-nowrap font-medium">
                  <DetailLink id={playbook.id} className="hover:underline">
                    {playbook.name}
                  </DetailLink>
                </TableCell>
                <TableCell>
                  <Badge variant="secondary" className="whitespace-nowrap">
                    {s!.status}
                  </Badge>
                </TableCell>
                {cells(s!.live)}
                {cells(s!.paper ?? s!.other)}
                <TableCell className={cn("text-right tabular-nums", tone(s!.replay?.per_contract))}>
                  {num(s!.replay?.per_contract)}
                </TableCell>
                <TableCell
                  className={cn(
                    "text-right tabular-nums",
                    s!.consistency?.consistent ? "font-semibold text-profit" : tone(s!.consistency?.last250),
                  )}
                >
                  {num(s!.consistency?.last250)}
                </TableCell>
                <TableCell className="whitespace-nowrap tabular-nums text-xs">
                  {s!.forward ? `${s!.forward.trades} / ${s!.forward.min}` : "–"}
                </TableCell>
                <TableCell className="max-w-64 text-xs text-amber-700 dark:text-amber-300">
                  {s!.flags.join(" · ") || "–"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

/** The evidence file's replay history, against the nomination bar (libs/journalexport/replay.py). */
function ConsistencyLine({ c }: { c: NonNullable<Strategy["consistency"]> }) {
  return (
    <div
      className={cn(
        "rounded-md px-2 py-1 text-xs",
        c.consistent ? "bg-profit/15 text-profit" : "bg-muted text-muted-foreground",
      )}
      title={c.consistent ? "meets the replay consistency bar" : c.why_not.join("; ")}
    >
      <span className="font-medium">{c.consistent ? "Consistent in replay" : "Replay history"}</span> · last 250{" "}
      <span className="tabular-nums">{num(c.last250)}</span> · last 60 <span className="tabular-nums">{num(c.last60)}</span>
      {c.t250 != null && <> · t {c.t250}</>}
      {c.months_positive != null && <> · {pct(c.months_positive)} months up</>}
      {!c.consistent && c.why_not.length > 0 && <div className="mt-0.5 opacity-80">{c.why_not.join(" · ")}</div>}
    </div>
  );
}

const yearOf = (split: string | undefined) => (split ?? "2023-01-01").slice(0, 4);
/** Which part of its replay history a strategy made money in. */
const eraVerdict = (e: NonNullable<Strategy["eras"]>): { label: string; cls: string } => {
  const b = e.before ? e.before.net > 0 : null;
  const a = e.after ? e.after.net > 0 : null;
  const y = yearOf(e.split);
  if (b == null && a == null) return { label: "no history", cls: "text-muted-foreground" };
  if (b == null) return { label: a ? `new, up from ${y}` : `new, down from ${y}`, cls: a ? "text-profit" : "text-loss" };
  if (a == null) return { label: `no trade from ${y}`, cls: "text-muted-foreground" };
  if (b && a) return { label: "both parts up", cls: "text-profit" };
  if (b && !a) return { label: `up only before ${y}`, cls: "text-amber-700 dark:text-amber-300" };
  if (!b && a) return { label: `up only from ${y}`, cls: "text-amber-700 dark:text-amber-300" };
  return { label: "both parts down", cls: "text-loss" };
};

/** The replay history in two parts, before and from the split: the same replay, summed apart. */
function EraPanels({ eras }: { eras: NonNullable<Strategy["eras"]> }) {
  const y = yearOf(eras.split);
  const part = (label: string, e: Era | null) => (
    <div className="rounded-lg border bg-muted/30 p-2" title={e ? `${e.from} to ${e.to}` : undefined}>
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      {e ? (
        <>
          <div className={cn("mt-1 text-base font-semibold tabular-nums", tone(e.net))}>{num(e.net)}</div>
          <dl className="mt-1 grid grid-cols-2 gap-x-2 text-xs">
            <dt className="text-muted-foreground">sessions</dt>
            <dd className="text-right tabular-nums">
              {e.traded} · {pct(e.won)} up
            </dd>
            <dt className="text-muted-foreground">per session</dt>
            <dd className={cn("text-right tabular-nums", tone(e.per_traded))}>{num(e.per_traded)}</dd>
            <dt className="text-muted-foreground">t</dt>
            <dd className="text-right tabular-nums">{e.t ?? "–"}</dd>
            <dt className="text-muted-foreground">months up</dt>
            <dd className="text-right tabular-nums">
              {pct(e.months_positive)} of {e.months}
            </dd>
          </dl>
        </>
      ) : (
        <div className="mt-1 text-xs text-muted-foreground">no replayed trade</div>
      )}
    </div>
  );
  const v = eraVerdict(eras);
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between text-xs">
        <span className="text-muted-foreground">Replay history in two parts · per contract, net of fees</span>
        <span className={cn("font-medium", v.cls)}>{v.label}</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {part(`Before ${y}`, eras.before)}
        {part(`${y} on`, eras.after)}
      </div>
    </div>
  );
}

type EraSort = "name" | "bNet" | "bT" | "aNet" | "aT" | "aPer";

/** Every strategy's replay history side by side in its two parts. */
function EraTable({
  rows,
  split,
}: {
  rows: { playbook: Playbook; strategy: Strategy | undefined }[];
  split: string | undefined;
}) {
  const [sort, setSort] = useState<EraSort>("aNet");
  const y = yearOf(split);
  const value = (r: (typeof rows)[number]): number | string => {
    const e = r.strategy?.eras;
    switch (sort) {
      case "name":
        return r.playbook.name;
      case "bNet":
        return e?.before?.net ?? -Infinity;
      case "bT":
        return e?.before?.t ?? -Infinity;
      case "aNet":
        return e?.after?.net ?? -Infinity;
      case "aT":
        return e?.after?.t ?? -Infinity;
      case "aPer":
        return e?.after?.per_traded ?? -Infinity;
    }
  };
  const sorted = rows
    .filter((r) => r.strategy?.eras && (r.strategy.eras.before || r.strategy.eras.after))
    .sort((a, b) => {
      const x = value(a),
        z = value(b);
      return typeof x === "string" ? x.localeCompare(z as string) : (z as number) - (x as number);
    });
  const without = rows.length - sorted.length;
  const head = (key: EraSort, label: string) => (
    <TableHead
      className={cn("cursor-pointer whitespace-nowrap text-right", sort === key && "text-foreground")}
      onClick={() => setSort(key)}
    >
      {label}
      {sort === key ? " ↓" : ""}
    </TableHead>
  );
  const cells = (e: Era | null) =>
    e ? (
      <>
        <TableCell className="text-right tabular-nums">{e.traded}</TableCell>
        <TableCell className={cn("text-right tabular-nums", tone(e.net))}>{num(e.net)}</TableCell>
        <TableCell className={cn("text-right tabular-nums", tone(e.per_traded))}>{num(e.per_traded)}</TableCell>
        <TableCell className="text-right tabular-nums">{e.t ?? "–"}</TableCell>
        <TableCell className="text-right tabular-nums">{pct(e.months_positive)}</TableCell>
      </>
    ) : (
      <TableCell colSpan={5} className="text-center text-muted-foreground">
        –
      </TableCell>
    );
  return (
    <Card className="mt-3">
      <CardContent className="p-0">
        <p className="border-b px-4 py-2 text-xs text-muted-foreground">
          Each strategy&apos;s nightly-replay history, one contract, net of the paper broker&apos;s fees, summed
          apart before {y} and from {y} on. t is of the mean over every session of the part. The split is a way
          to read the record, not a finding: a replay is not execution.
          {without > 0 && ` ${without} playbook${without > 1 ? "s" : ""} in this filter have no replay history.`}
        </p>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="cursor-pointer" onClick={() => setSort("name")}>
                Strategy{sort === "name" ? " ↓" : ""}
              </TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="whitespace-nowrap">Reading</TableHead>
              <TableHead className="text-right whitespace-nowrap">Before {y} · sessions</TableHead>
              {head("bNet", "net")}
              <TableHead className="text-right whitespace-nowrap">/ session</TableHead>
              {head("bT", "t")}
              <TableHead className="text-right whitespace-nowrap">months up</TableHead>
              <TableHead className="text-right whitespace-nowrap">{y} on · sessions</TableHead>
              {head("aNet", "net")}
              {head("aPer", "/ session")}
              {head("aT", "t")}
              <TableHead className="text-right whitespace-nowrap">months up</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map(({ playbook, strategy: s }) => {
              const v = eraVerdict(s!.eras!);
              return (
                <TableRow key={playbook.id}>
                  <TableCell className="whitespace-nowrap font-medium">
                    <DetailLink id={playbook.id} className="hover:underline">
                      {playbook.name}
                    </DetailLink>
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary" className="whitespace-nowrap">
                      {s!.status}
                    </Badge>
                  </TableCell>
                  <TableCell className={cn("whitespace-nowrap text-xs font-medium", v.cls)}>{v.label}</TableCell>
                  {cells(s!.eras!.before)}
                  {cells(s!.eras!.after)}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
