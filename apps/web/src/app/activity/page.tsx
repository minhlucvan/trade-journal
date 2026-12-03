"use client";

/**
 * LOCAL PATCH (FinCAS): the firm's activity feed, in place of "Missed trades".
 *
 * One time-ordered stream: the Telegram messages the firm sent, alerts, worker runs, the
 * daily desk checklist, and every live and paper entry and exit. FinCAS writes it to
 * `/activity.json` every two minutes (workers/firm_desk/journal_feed) from structured
 * records only -- never raw logs -- with every free-text field redacted, because this page is
 * served from an internet-facing host. The page only draws it.
 */
import { Suspense, useEffect, useMemo, useState } from "react";
import { FilterBar } from "@/components/filter-bar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";

interface Event {
  ts: string;
  kind: "telegram" | "alert" | "worker" | "routine" | "live" | "paper" | string;
  level: "info" | "warn" | "alert" | "trade" | string;
  title: string;
  text: string;
  source: string;
}
interface Doc {
  generated_at: string;
  source: string;
  events: Event[];
}

const KINDS: { key: string; label: string; kinds: string[] }[] = [
  { key: "all", label: "All", kinds: [] },
  { key: "trades", label: "Entries & exits", kinds: ["live", "paper"] },
  { key: "alerts", label: "Alerts", kinds: ["alert"] },
  { key: "telegram", label: "Telegram", kinds: ["telegram"] },
  { key: "workers", label: "Workers", kinds: ["worker"] },
  { key: "routine", label: "Checklist", kinds: ["routine"] },
];

const KIND_LABEL: Record<string, string> = {
  live: "LIVE",
  paper: "paper",
  alert: "alert",
  telegram: "telegram",
  worker: "worker",
  routine: "checklist",
};

const dot = (e: Event) =>
  e.level === "alert"
    ? "bg-loss"
    : e.level === "warn"
      ? "bg-amber-500"
      : e.kind === "live"
        ? "bg-primary"
        : e.level === "trade"
          ? "bg-profit"
          : "bg-muted-foreground/40";

const timeIct = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
const dayIct = (iso: string) =>
  new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });

export default function ActivityPage() {
  return (
    <Suspense>
      <Activity />
    </Suspense>
  );
}

function Activity() {
  const { data, error, refresh } = useApi<Doc>("/activity.json");
  const [kind, setKind] = useState("all");
  const [problems, setProblems] = useState(false);
  const [query, setQuery] = useState("");
  useEffect(() => {
    const id = setInterval(refresh, 60_000);
    return () => clearInterval(id);
  }, [refresh]);

  const events = useMemo(() => {
    const want = KINDS.find((k) => k.key === kind)?.kinds ?? [];
    const q = query.trim().toLowerCase();
    return (data?.events ?? []).filter(
      (e) =>
        (!want.length || want.includes(e.kind)) &&
        (!problems || e.level === "alert" || e.level === "warn") &&
        (!q || `${e.title} ${e.text} ${e.source}`.toLowerCase().includes(q)),
    );
  }, [data, kind, problems, query]);

  const byDay = useMemo(() => {
    const out: [string, Event[]][] = [];
    for (const e of events) {
      const d = dayIct(e.ts);
      if (out.length && out[out.length - 1]![0] === d) out[out.length - 1]![1].push(e);
      else out.push([d, [e]]);
    }
    return out;
  }, [events]);

  const counts = Object.fromEntries(
    KINDS.map((k) => [k.key, (data?.events ?? []).filter((e) => !k.kinds.length || k.kinds.includes(e.kind)).length]),
  );

  return (
    <div>
      <FilterBar title="Activity" />
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          {KINDS.map((k) => (
            <Button
              key={k.key}
              size="sm"
              variant={kind === k.key ? "secondary" : "ghost"}
              className="h-8"
              onClick={() => setKind(k.key)}
            >
              {k.label} <span className="tabular-nums text-muted-foreground">{counts[k.key] ?? 0}</span>
            </Button>
          ))}
          <Button
            size="sm"
            variant={problems ? "secondary" : "ghost"}
            className="h-8"
            onClick={() => setProblems(!problems)}
          >
            Problems only
          </Button>
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            className="h-8 w-48"
          />
          <span className="ml-auto text-xs text-muted-foreground">
            {data ? `Updated ${data.generated_at} ICT · refreshes every minute` : error ? `No activity yet (${error})` : "Loading…"}
          </span>
        </div>

        {byDay.map(([day, items]) => (
          <section key={day}>
            <h2 className="mb-1 text-sm font-semibold text-muted-foreground">
              {day} <span className="tabular-nums">({items.length})</span>
            </h2>
            <Card>
              <CardContent className="divide-y p-0">
                {items.map((e, i) => (
                  <div key={`${e.ts}-${i}`} className="flex gap-3 px-3 py-2 text-sm">
                    <span className="w-16 shrink-0 tabular-nums text-muted-foreground">{timeIct(e.ts)}</span>
                    <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", dot(e))} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className={cn("font-medium break-words", e.level === "alert" && "text-loss")}>{e.title}</span>
                        <Badge variant="outline" className="text-[10px] uppercase">
                          {KIND_LABEL[e.kind] ?? e.kind}
                        </Badge>
                        {e.source && <span className="text-xs text-muted-foreground">{e.source}</span>}
                      </div>
                      {e.text && e.text !== e.title && (
                        <p className="mt-0.5 whitespace-pre-line break-words text-xs text-muted-foreground">{e.text}</p>
                      )}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </section>
        ))}
        {data && events.length === 0 && (
          <p className="py-16 text-center text-sm text-muted-foreground">Nothing matches.</p>
        )}
      </div>
    </div>
  );
}
