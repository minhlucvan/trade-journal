/**
 * LOCAL PATCH (FinCAS): notebook documents in three formats.
 *
 * A note's `content` means different things by `format`:
 *   markdown  the existing editable Markdown (default; every pre-patch note)
 *   html      a complete HTML document, served sandboxed (own scripts, no app origin)
 *   pdf       a `data:application/pdf;base64,...` string, served as application/pdf
 */
export const NOTE_FORMATS = ["markdown", "html", "pdf"] as const;
export type NoteFormat = (typeof NOTE_FORMATS)[number];

export const PDF_DATA_PREFIX = "data:application/pdf;base64,";

export const isNoteFormat = (value: unknown): value is NoteFormat =>
  typeof value === "string" && (NOTE_FORMATS as readonly string[]).includes(value);

/** Null when the pair is acceptable, else the reason it is refused. */
export const contentProblem = (format: NoteFormat, content: string): string | null => {
  if (format === "pdf" && content && !content.slice(0, 64).toLowerCase().startsWith(PDF_DATA_PREFIX))
    return `A pdf note's content must be a ${PDF_DATA_PREFIX}... data URL.`;
  return null;
};

/** Bytes of a pdf note's data URL; null when it is not one. */
export const decodePdf = (content: string): Buffer | null => {
  const comma = content.indexOf(",");
  if (comma < 0 || !content.slice(0, comma + 1).toLowerCase().startsWith(PDF_DATA_PREFIX))
    return null;
  return Buffer.from(content.slice(comma + 1), "base64");
};

/** The format an uploaded file implies, from its extension. */
export const formatForFilename = (name: string): NoteFormat | null => {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (ext === "md" || ext === "markdown" || ext === "txt") return "markdown";
  if (ext === "html" || ext === "htm") return "html";
  if (ext === "pdf") return "pdf";
  return null;
};

/** The headers for a sandboxed HTML document: its scripts run, the app's origin is never its own. */
export const SANDBOX_CSP =
  "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads";

/**
 * In the sandbox's opaque origin `localStorage`/`sessionStorage` throw SecurityError, which
 * kills a document whose scripts touch them unguarded. This shim, put ahead of the document's
 * own scripts, swaps in a per-page in-memory store when (and only when) they throw.
 */
const STORAGE_SHIM =
  "<script>(function(){function m(){var d={};return{get length(){return Object.keys(d).length},key:function(i){return Object.keys(d)[i]||null},getItem:function(k){return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null},setItem:function(k,v){d[k]=String(v)},removeItem:function(k){delete d[k]},clear:function(){d={}}}}" +
  '["localStorage","sessionStorage"].forEach(function(n){try{window[n].length}catch(e){try{Object.defineProperty(window,n,{value:m(),configurable:true})}catch(_){}}})})();</script>';

/** The document as served in the sandbox: the storage shim right after <head> (or the doctype). */
export const withSandboxShim = (html: string): string => {
  const head = /<head\b[^>]*>/i.exec(html);
  if (head) return html.slice(0, head.index + head[0].length) + STORAGE_SHIM + html.slice(head.index + head[0].length);
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  if (doctype) return doctype[0] + STORAGE_SHIM + html.slice(doctype[0].length);
  return STORAGE_SHIM + html;
};
