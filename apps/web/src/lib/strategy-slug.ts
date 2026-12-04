/** LOCAL PATCH (FinCAS): the file name FinCAS writes a strategy's detail under — the same rule as
 * `libs/journalexport/strategy_detail.slug`. */
export const strategySlug = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "") || "unnamed";
