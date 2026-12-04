import { cn, fmtMoney, pnlClass } from "@/lib/utils";
import { MonetaryValue } from "./privacy";

/** Signed P&L text — the sign carries polarity; color only reinforces it. */
export function Pnl({
  value,
  className,
  // LOCAL PATCH (FinCAS): VND, as `fmtMoney`. Upstream's "USD" put a dollar sign on
  // every trade page's headline net while its Gross and Fees read in dong.
  currency = "VND",
}: {
  value: number;
  className?: string;
  currency?: string;
}) {
  return (
    <span className={cn("tnum", pnlClass(value), className)}>
      <MonetaryValue>{fmtMoney(value, currency)}</MonetaryValue>
    </span>
  );
}
