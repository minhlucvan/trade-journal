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

/** The message a sandboxed HTML note posts to open another note in the app. */
export const OPEN_NOTE_MESSAGE = "fincas-open-note";
const LINK_VALUE = /^[\w:.\-/]{1,200}$/;

/**
 * The parent's reading of a message from the note frame: exactly `{type, note?, tag?}` with
 * one of note/tag a short id-like string, else null. Anything else is ignored.
 */
export const parseOpenNoteMessage = (data: unknown): { note?: string; tag?: string } | null => {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  if (record.type !== OPEN_NOTE_MESSAGE) return null;
  if (Object.keys(record).some((key) => key !== "type" && key !== "note" && key !== "tag"))
    return null;
  const { note, tag } = record;
  if (note !== undefined && (typeof note !== "string" || !LINK_VALUE.test(note))) return null;
  if (tag !== undefined && (typeof tag !== "string" || !LINK_VALUE.test(tag))) return null;
  if (typeof note === "string") return { note };
  if (typeof tag === "string") return { tag };
  return null;
};

/**
 * Put ahead of the document's own scripts in the sandboxed inline view:
 *  1. In the opaque origin `localStorage`/`sessionStorage` throw SecurityError, which kills a
 *     document whose scripts touch them unguarded; swap in a per-page in-memory store then.
 *  2. A plain click on a link to this journal's `/notebook?note=` or `?tag=` is sent to the
 *     parent as `{type: "fincas-open-note", note?, tag?}` instead of loading the app inside the
 *     frame. Top level (the "New tab" view) the link simply navigates the tab: a sandboxed
 *     document may always navigate itself. No allow-top-navigation is needed or granted.
 */
const SANDBOX_SHIM =
  "<script>(function(){function m(){var d={};return{get length(){return Object.keys(d).length},key:function(i){return Object.keys(d)[i]||null},getItem:function(k){return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null},setItem:function(k,v){d[k]=String(v)},removeItem:function(k){delete d[k]},clear:function(){d={}}}}" +
  '["localStorage","sessionStorage"].forEach(function(n){try{window[n].length}catch(e){try{Object.defineProperty(window,n,{value:m(),configurable:true})}catch(_){}}});' +
  "if(window.parent===window)return;" +
  'document.addEventListener("click",function(e){if(e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;' +
  'var t=e.target;var a=t&&t.closest?t.closest("a"):null;if(!a)return;' +
  'var h=a.getAttribute("href")||a.getAttribute("xlink:href");if(!h)return;' +
  'var tg=(a.getAttribute("target")||"").toLowerCase();if(tg&&tg!=="_self"&&tg!=="_top"&&tg!=="_parent")return;' +
  "var u;try{u=new URL(h,location.href)}catch(_){return}" +
  'if(u.origin!==location.origin||u.pathname!=="/notebook")return;' +
  'var n=u.searchParams.get("note"),g=u.searchParams.get("tag");if(!n&&!g)return;' +
  'e.preventDefault();var msg={type:"' +
  OPEN_NOTE_MESSAGE +
  '"};if(n)msg.note=n;else msg.tag=g;window.parent.postMessage(msg,location.origin)},true)})();</script>';

/** The document as served in the sandbox: the shim right after <head> (or the doctype). */
export const withSandboxShim = (html: string): string => {
  const head = /<head\b[^>]*>/i.exec(html);
  if (head)
    return (
      html.slice(0, head.index + head[0].length) +
      SANDBOX_SHIM +
      html.slice(head.index + head[0].length)
    );
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  if (doctype) return doctype[0] + SANDBOX_SHIM + html.slice(doctype[0].length);
  return SANDBOX_SHIM + html;
};
