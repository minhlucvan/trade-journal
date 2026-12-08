/**
 * FinCAS: the instrument a journal symbol trades.
 *
 * The FinCAS feed files every fill under `<instrument>-<sleeve>` (for example
 * `VN30F1M-loss-breaker-orb`), because the journal FIFO-nets within a symbol and
 * two sleeves sharing `VN30F1M` would pair against each other. Live fills carry the
 * exchange contract code instead (`41I1GB000-loss-breaker-orb`). Grouping reports on
 * the raw symbol therefore lists strategies and contract months, not instruments;
 * strategies already have their own breakdown (playbooks). This maps a symbol back
 * to the instrument it trades. Anything it does not recognise passes through as is.
 */
const VN30F_CONTRACT = /^41I1[A-Z0-9]{5}(?:-|$)/i;
const VN30F_SERIES = /^VN30F1M(?:-|$)/i;

export const instrumentOf = (symbol: string): string => {
  const s = (symbol ?? "").trim();
  if (VN30F_SERIES.test(s) || VN30F_CONTRACT.test(s)) return "VN30F1M";
  return s;
};
