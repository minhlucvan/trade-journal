"use client";
import { OptionSelect } from "@/components/ui/option-select";

import { Suspense, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FolderPlus,
  Link2,
  Maximize2,
  Plus,
  Search,
  Upload,
} from "lucide-react";
import { FilterBar } from "@/components/filter-bar";
import { VoiceNote } from "@/components/voice-note";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { RichEditor, type RichEditorHandle } from "@/components/rich-editor";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Attachments } from "@/components/attachments";
import { ReviewExport } from "@/components/review-export";
import { useAutosave } from "@/lib/use-autosave";
import { postJson, useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";
import {
  formatForFilename,
  parseOpenNoteMessage,
  PDF_DATA_PREFIX,
  type NoteFormat,
} from "@/lib/note-format";

interface NoteRow {
  id: string;
  folderId: string;
  title: string;
  /** "" for html/pdf in the lite listing; their bytes come from /api/notes/{id}/raw. */
  content: string;
  /** LOCAL PATCH (FinCAS): absent on a pre-patch server, read as markdown. */
  format?: NoteFormat;
  size?: number;
  updatedAt: string;
}

interface FolderRow {
  id: string;
  name: string;
  kind: string;
  parentId?: string | null;
}

/** LOCAL PATCH (FinCAS): the largest file the upload accepts (a PDF travels as base64, +33%). */
const MAX_UPLOAD_BYTES = 40 * 1024 * 1024;

const fmtSize = (n?: number) =>
  n === undefined
    ? ""
    : n >= 1024 * 1024
      ? `${(n / 1024 / 1024).toFixed(1)} MB`
      : `${Math.max(1, Math.round(n / 1024))} KB`;

/** Children by parent; a folder whose parent is gone is top level. */
const folderTree = (rows: FolderRow[]) => {
  const ids = new Set(rows.map((f) => f.id));
  const children = new Map<string | null, FolderRow[]>();
  for (const f of rows) {
    if (f.id === "all") continue;
    const parent = f.parentId && ids.has(f.parentId) && f.parentId !== f.id ? f.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), f]);
  }
  const flat: { folder: FolderRow; depth: number }[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const f of children.get(parent) ?? []) {
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      flat.push({ folder: f, depth });
      walk(f.id, depth + 1);
    }
  };
  walk(null, 0);
  return { children, flat };
};

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the file."));
    reader.readAsDataURL(file);
  });

export default function NotebookPage() {
  return (
    <Suspense>
      <Notebook />
    </Suspense>
  );
}

function Notebook() {
  // LOCAL PATCH (FinCAS): the URL is the selection. `?note=<id>` opens a note, `?folder=<id>`
  // the folder (`all` included, written whenever a person picks from the list), and
  // `?tag=<tag>` resolves to the newest note carrying that tag, then becomes `?note=`.
  // A `?note=` with no `folder` (a link from elsewhere) resolves to the note's own folder.
  const params = useSearchParams();
  const router = useRouter();
  const urlNote = params.get("note");
  const urlTag = params.get("tag");
  const urlFolder = params.get("folder");
  const folder = urlFolder ?? "all";
  const selectedId = urlNote;
  const go = (
    next: { note?: string | null; folder?: string | null; tag?: string },
    how: "push" | "replace" = "push",
  ) => {
    const q = new URLSearchParams();
    if (next.tag) q.set("tag", next.tag);
    else {
      const n = next.note === undefined ? urlNote : next.note;
      const f = next.folder === undefined ? urlFolder : next.folder;
      if (n) q.set("note", n);
      if (f) q.set("folder", f);
    }
    const qs = q.toString();
    const url = qs ? `/notebook?${qs}` : "/notebook";
    if (how === "push") router.push(url, { scroll: false });
    else router.replace(url, { scroll: false });
  };
  const setFolder = (id: string) => go({ folder: id, note: null });
  const setSelectedId = (id: string | null) => go({ note: id, folder });
  const openLinked = (target: { note?: string; tag?: string }) =>
    target.note ? go({ note: target.note, folder: null }) : target.tag && go({ tag: target.tag });
  const [search, setSearch] = useState("");
  const [folderOpen, setFolderOpen] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [folderError, setFolderError] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [folderParent, setFolderParent] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [uploadStatus, setUploadStatus] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const { data, refresh } = useApi<{ notes: NoteRow[]; folders: FolderRow[] }>(
    `/api/notes?folder=${folder}&q=${encodeURIComponent(search)}&lite=1`,
  );
  const listed = data?.notes.find((note) => note.id === selectedId) ?? null;
  // A note outside the current listing (another folder, filtered out by search) is fetched alone.
  const lookup = useApi<{ note: NoteRow }>(
    selectedId && data && !listed ? `/api/notes/${encodeURIComponent(selectedId)}?lite=1` : null,
  );
  const selected = listed ?? lookup.data?.note ?? null;
  const notFound = Boolean(selectedId && data && !listed && lookup.error);
  const tagLookup = useApi<{ notes: NoteRow[] }>(
    urlTag ? `/api/notes?folder=all&tag=${encodeURIComponent(urlTag)}&lite=1` : null,
  );
  const tagMissing = Boolean(urlTag && tagLookup.data && tagLookup.data.notes.length === 0);
  const tagError = urlTag ? tagLookup.error : null;
  const tree = useMemo(() => folderTree(data?.folders ?? []), [data?.folders]);

  useEffect(() => {
    const first = urlTag ? tagLookup.data?.notes[0] : undefined;
    if (first) go({ note: first.id, folder: null }, "replace");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlTag, tagLookup.data]);
  useEffect(() => {
    if (selectedId && urlFolder === null && selected && selected.id === selectedId)
      go({ note: selectedId, folder: selected.folderId }, "replace");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, urlFolder, selected?.id]);
  // Open the tree down to the current folder.
  useEffect(() => {
    if (folder === "all" || !data?.folders) return;
    const byId = new Map(data.folders.map((f) => [f.id, f]));
    setExpanded((prev) => {
      const next = new Set(prev);
      let cur = byId.get(folder);
      const guard = new Set<string>();
      while (cur && !guard.has(cur.id)) {
        guard.add(cur.id);
        next.add(cur.id);
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      }
      return next.size === prev.size ? prev : next;
    });
  }, [folder, data?.folders]);
  // Bring the selected folder and note into view (no movement when already visible).
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      document
        .querySelector(`[data-folder-id="${CSS.escape(folder)}"]`)
        ?.scrollIntoView({ block: "nearest" });
      if (selectedId)
        document
          .querySelector(`[data-note-id="${CSS.escape(selectedId)}"]`)
          ?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [folder, selectedId, data, expanded]);
  const selectFolder = setFolder;
  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const openFolderDialog = () => {
    setFolderError("");
    setFolderParent(folder === "all" ? "" : folder);
    setFolderOpen(true);
  };

  /** LOCAL PATCH (FinCAS): .md/.html/.pdf files into the current folder, format from the extension. */
  const uploadFiles = async (files: File[]) => {
    if (!files.length) return;
    const target = folder === "all" ? "my-notes" : folder;
    const done: string[] = [];
    const refused: string[] = [];
    let lastId: string | null = null;
    for (const file of files) {
      const format = formatForFilename(file.name);
      if (!format) {
        refused.push(`${file.name} (not .md, .html or .pdf)`);
        continue;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        refused.push(`${file.name} (over ${fmtSize(MAX_UPLOAD_BYTES)})`);
        continue;
      }
      setUploadStatus(`Uploading ${file.name}…`);
      try {
        let content: string;
        if (format === "pdf") {
          const url = await readAsDataUrl(file);
          content = PDF_DATA_PREFIX + url.slice(url.indexOf(",") + 1);
        } else {
          content = await file.text();
        }
        const title = file.name.replace(/\.[^.]+$/, "") || file.name;
        const result = await postJson<{ id: string }>("/api/notes", {
          folderId: target,
          title,
          content,
          format,
        });
        lastId = result.id;
        done.push(file.name);
      } catch (error) {
        refused.push(`${file.name} (${error instanceof Error ? error.message : "failed"})`);
      }
    }
    refresh();
    if (lastId) setSelectedId(lastId);
    setUploadStatus(
      [
        done.length ? `Uploaded ${done.length} file${done.length > 1 ? "s" : ""}.` : "",
        refused.length ? `Not uploaded: ${refused.join(", ")}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
  };
  const onDragOver = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    if (!dragging) setDragging(true);
  };
  const onDrop = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    setDragging(false);
    void uploadFiles(Array.from(event.dataTransfer.files));
  };

  const createNote = async () => {
    const result = await postJson<{ id: string }>("/api/notes", {
      folderId: folder === "all" ? "my-notes" : folder,
      title: "Untitled",
    });
    refresh();
    setSelectedId(result.id);
  };

  const createFolder = async () => {
    if (creatingFolder || !folderName.trim()) return;
    setCreatingFolder(true);
    setFolderError("");
    try {
      const result = await postJson<{ id: string }>("/api/folders", {
        name: folderName,
        parentId: folderParent || null,
      });
      if (folderParent) setExpanded((prev) => new Set(prev).add(folderParent));
      go({ folder: result.id, note: null });
      setSearch("");
      refresh();
      setFolderOpen(false);
      setFolderName("");
    } catch (error) {
      setFolderError(
        error instanceof Error ? error.message : "Could not create the folder. Try again.",
      );
    } finally {
      setCreatingFolder(false);
    }
  };

  return (
    <div>
      <Dialog open={folderOpen} onOpenChange={(open) => !creatingFolder && setFolderOpen(open)}>
        <DialogContent>
          <DialogTitle>New folder</DialogTitle>
          <DialogDescription>Organize your notes in a named folder.</DialogDescription>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void createFolder();
            }}
          >
            <label className="block space-y-2 text-sm">
              <span>Folder name</span>
              <Input
                autoFocus
                value={folderName}
                maxLength={100}
                required
                disabled={creatingFolder}
                onChange={(event) => {
                  setFolderName(event.target.value);
                  setFolderError("");
                }}
              />
            </label>
            <label className="block space-y-2 text-sm">
              <span>Inside</span>
              <OptionSelect
                aria-label="Parent folder"
                value={folderParent}
                onValueChange={setFolderParent}
                disabled={creatingFolder}
                className="h-9 w-full rounded-lg border bg-card px-2 text-sm"
              >
                <option value="">Top level</option>
                {tree.flat.map(({ folder: f, depth }) => (
                  <option key={f.id} value={f.id}>
                    {"\u00a0\u00a0".repeat(depth) + f.name}
                  </option>
                ))}
              </OptionSelect>
            </label>
            {folderError && (
              <p role="alert" className="text-sm text-destructive">
                {folderError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={creatingFolder}
                onClick={() => setFolderOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={creatingFolder || !folderName.trim()}>
                {creatingFolder ? "Creating…" : "Create folder"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <FilterBar
        title="Notebook"
        actions={
          <div className="flex items-center gap-2">
            <input
              ref={fileInput}
              type="file"
              multiple
              accept=".md,.markdown,.txt,.html,.htm,.pdf,text/markdown,text/html,application/pdf"
              className="hidden"
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = "";
                void uploadFiles(files);
              }}
            />
            <Button
              size="sm"
              variant="outline"
              title="Upload .md, .html or .pdf into the current folder (or drop files on the notebook)"
              onClick={() => fileInput.current?.click()}
            >
              <Upload />
              Upload
            </Button>
            <Button size="sm" onClick={createNote}>
              <Plus />
              New note
            </Button>
          </div>
        }
      />
      {uploadStatus && (
        <p role="status" className="border-b px-3 py-1.5 text-xs text-muted-foreground">
          {uploadStatus}
        </p>
      )}
      <div
        className="notebook-workspace relative"
        data-note-open={Boolean(selectedId)}
        onDragOver={onDragOver}
        onDragLeave={(event) => {
          if (event.currentTarget === event.target) setDragging(false);
        }}
        onDrop={onDrop}
      >
        {dragging && (
          <div className="pointer-events-none absolute inset-2 z-10 flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-background/80 text-sm font-medium">
            Drop .md, .html or .pdf files to add them to{" "}
            {folder === "all"
              ? "My notes"
              : (data?.folders.find((f) => f.id === folder)?.name ?? "this folder")}
          </div>
        )}
        <div className="notebook-folders min-w-0 space-y-0.5 overflow-y-auto border-r p-2">
          <button
            data-folder-id="all"
            className={cn(
              "w-full rounded-md px-2.5 py-1.5 text-left text-sm",
              folder === "all"
                ? "bg-accent font-medium"
                : "text-muted-foreground hover:bg-accent/60",
            )}
            onClick={() => setFolder("all")}
          >
            All notes
          </button>
          <FolderBranch
            parent={null}
            depth={0}
            tree={tree.children}
            expanded={expanded}
            selected={folder}
            onSelect={selectFolder}
            onToggle={toggle}
          />
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start text-muted-foreground"
            onClick={openFolderDialog}
          >
            <FolderPlus />
            New folder
          </Button>
        </div>

        <div className="notebook-list min-w-0 overflow-y-auto border-r">
          <div className="sticky top-0 z-[1] space-y-2 border-b bg-background p-2">
            <div className="flex min-w-0 items-center gap-2 xl:hidden">
              <OptionSelect
                aria-label="Note folder"
                value={folder}
                onValueChange={(next) => setFolder(next)}
                className="h-9 min-w-0 flex-1 rounded-lg border bg-card px-2 text-sm"
              >
                <option value="all">All notes</option>
                {tree.flat.map(({ folder: item, depth }) => (
                  <option key={item.id} value={item.id}>
                    {"\u00a0\u00a0".repeat(depth) + item.name}
                  </option>
                ))}
              </OptionSelect>
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9 shrink-0"
                aria-label="New folder"
                onClick={openFolderDialog}
              >
                <FolderPlus />
              </Button>
            </div>
            <div className="relative">
              <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search notes"
                className="pl-8"
              />
            </div>
          </div>
          {data?.notes.length === 0 && (
            <p className="p-6 text-center text-sm text-muted-foreground">No notes here yet.</p>
          )}
          {data?.notes.map((note) => (
            <button
              key={note.id}
              data-note-id={note.id}
              className={cn(
                "block w-full border-b px-3 py-2.5 text-left hover:bg-accent/40",
                selectedId === note.id && "bg-accent/60",
              )}
              onClick={() => setSelectedId(note.id)}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                {note.format && note.format !== "markdown" && (
                  <span className="shrink-0 rounded border px-1 text-[10px] font-semibold uppercase leading-4 text-muted-foreground">
                    {note.format}
                  </span>
                )}
                <span className="truncate text-sm font-medium">{note.title || "Untitled"}</span>
              </div>
              <div className="truncate text-xs text-muted-foreground">
                {note.updatedAt.slice(0, 10)} ·{" "}
                {note.format && note.format !== "markdown"
                  ? `${note.format === "pdf" ? "PDF document" : "HTML document"}${note.size ? ` · ${fmtSize(note.format === "pdf" ? Math.round((note.size * 3) / 4) : note.size)}` : ""}`
                  : note.content.slice(0, 60) || "empty"}
              </div>
            </button>
          ))}
        </div>

        <div className="notebook-editor flex min-w-0 flex-col overflow-y-auto p-3 sm:p-4">
          {selectedId && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mb-3 self-start md:hidden"
              onClick={() => setSelectedId(null)}
            >
              <ArrowLeft />
              Back to notes
            </Button>
          )}
          {urlTag && (tagMissing || tagError) ? (
            <NotePlaceholder
              title="No note found"
              detail={tagError ? `Could not look up the tag "${urlTag}": ${tagError}` : `No note carries the tag "${urlTag}".`}
            />
          ) : urlTag ? (
            <p className="py-24 text-center text-sm text-muted-foreground">Opening {urlTag}…</p>
          ) : notFound ? (
            <NotePlaceholder
              title="Note not found"
              detail={`There is no note with the id "${selectedId}". It may have been deleted or the link is wrong.`}
            />
          ) : selected && selected.format && selected.format !== "markdown" ? (
            <DocumentViewer
              key={selected.id}
              note={selected}
              onChanged={refresh}
              onOpenLink={openLinked}
            />
          ) : selected ? (
            <NoteEditor key={selected.id} note={selected} onChanged={refresh} />
          ) : selectedId ? (
            <p className="py-24 text-center text-sm text-muted-foreground">Opening note…</p>
          ) : (
            <p className="py-24 text-center text-sm text-muted-foreground">
              Select or create a note.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function NoteEditor({ note, onChanged }: { note: NoteRow; onChanged: () => void }) {
  const [title, setTitle] = useState(note.title);
  const [content, setContent] = useState(note.content);
  const [mode, setMode] = useState<"edit" | "preview">(note.content.trim() ? "preview" : "edit");
  const editor = useRef<RichEditorHandle>(null);
  const {
    save: queueSave,
    status,
    flush,
  } = useAutosave(`/api/notes/${note.id}`, "PATCH", onChanged);
  const save = (title: string, content: string) => queueSave({ title, content });

  return (
    <Card className="mx-auto w-full max-w-[880px]">
      <CardContent className="space-y-3 pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
              save(event.target.value, content);
            }}
            className="notebook-editor-title border-0 px-0 text-lg font-semibold shadow-none focus-visible:ring-0"
            placeholder="Title"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setMode(mode === "preview" ? "edit" : "preview")}
          >
            {mode === "preview" ? "Edit" : "Preview"}
          </Button>
          <CopyLinkButton noteId={note.id} />
          <VoiceNote
            onPrepare={() => editor.current?.focus()}
            onText={(text) => {
              const next = content ? `${content} ${text}` : text;
              setContent(next);
              save(title, next);
            }}
          />
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive"
            onClick={async () => {
              if (confirm("Delete this note?")) {
                await postJson(`/api/notes/${note.id}`, undefined, "DELETE");
                onChanged();
              }
            }}
          >
            Delete
          </Button>
        </div>
        <RichEditor
          editorRef={editor}
          mode={mode}
          onModeChange={setMode}
          showModeToggle={false}
          paper
          value={content}
          onChange={(value) => {
            setContent(value);
            save(title, value);
          }}
        />
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span role="status">{status}</span>
          <Button variant="ghost" size="sm" onClick={() => void flush()}>
            Save now
          </Button>
        </div>
        <ReviewExport document={{ title: title || "Journal note", lines: [content] }} />
        <Attachments type="note" id={note.id} />
      </CardContent>
    </Card>
  );
}

/** LOCAL PATCH (FinCAS): the sidebar's folder tree, collapsible per branch. */
function FolderBranch({
  parent,
  depth,
  tree,
  expanded,
  selected,
  onSelect,
  onToggle,
}: {
  parent: string | null;
  depth: number;
  tree: Map<string | null, FolderRow[]>;
  expanded: Set<string>;
  selected: string;
  onSelect: (id: string) => void;
  onToggle: (id: string) => void;
}) {
  const rows = tree.get(parent) ?? [];
  if (depth > 12) return null;
  return (
    <>
      {rows.map((f) => {
        const kids = tree.get(f.id)?.length ?? 0;
        const open = expanded.has(f.id);
        return (
          <div key={f.id}>
            <div
              className={cn(
                "flex w-full items-start rounded-md text-sm",
                selected === f.id
                  ? "bg-accent font-medium"
                  : "text-muted-foreground hover:bg-accent/60",
              )}
              style={{ paddingLeft: depth * 10 }}
              data-folder-id={f.id}
            >
              {kids ? (
                <button
                  type="button"
                  aria-label={open ? `Collapse ${f.name}` : `Expand ${f.name}`}
                  aria-expanded={open}
                  className="mt-1.5 shrink-0 rounded p-0.5 hover:bg-accent"
                  onClick={() => onToggle(f.id)}
                >
                  {open ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
              ) : (
                <span className="w-[18px] shrink-0" />
              )}
              <button
                type="button"
                className="min-w-0 flex-1 break-words py-1.5 pl-1 pr-2 text-left"
                onClick={() => onSelect(f.id)}
              >
                {f.name}
              </button>
            </div>
            {kids > 0 && open && (
              <FolderBranch
                parent={f.id}
                depth={depth + 1}
                tree={tree}
                expanded={expanded}
                selected={selected}
                onSelect={onSelect}
                onToggle={onToggle}
              />
            )}
          </div>
        );
      })}
    </>
  );
}

/**
 * LOCAL PATCH (FinCAS): an HTML or PDF note, filling the reading pane.
 *
 * Both come from /api/notes/{id}/raw. The HTML response carries `Content-Security-Policy:
 * sandbox allow-scripts ...` WITHOUT allow-same-origin, and the browser applies the union of
 * that and the frame's own flags, so the document always runs in an opaque origin: its
 * scripts run, it cannot read the parent, the session cookie or call the API as the user
 * (the same holds when it is opened in a new tab). The frame attribute lists
 * allow-same-origin only because some embedded browsers (Electron panes) refuse to load
 * any frame sandboxed without it; it cannot widen what the header removes.
 * A PDF is not sandboxed: the browser's PDF viewer refuses a sandboxed frame.
 */
function DocumentViewer({
  note,
  onChanged,
  onOpenLink,
}: {
  note: NoteRow;
  onChanged: () => void;
  onOpenLink: (target: { note?: string; tag?: string }) => void;
}) {
  const [title, setTitle] = useState(note.title);
  const frameBox = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const openRef = useRef(onOpenLink);
  openRef.current = onOpenLink;
  // A notebook link clicked inside the sandboxed document arrives as a message from THIS
  // frame (the shim in lib/note-format.ts); nothing else, and no other shape, is acted on.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const target = parseOpenNoteMessage(event.data);
      if (target) openRef.current(target);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  const { save, status } = useAutosave(`/api/notes/${note.id}`, "PATCH", onChanged);
  const raw = `/api/notes/${note.id}/raw`;
  // Reload the frame when the document changes, not when the title does.
  const src = `${raw}?v=${note.size ?? 0}`;
  const isPdf = note.format === "pdf";
  return (
    <div className="flex min-h-[480px] w-full flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded border px-1.5 text-[11px] font-semibold uppercase leading-5 text-muted-foreground">
          {note.format}
        </span>
        <Input
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
            save({ title: event.target.value });
          }}
          className="h-8 min-w-[160px] flex-1 border-0 px-0 text-base font-semibold shadow-none focus-visible:ring-0"
          placeholder="Title"
          aria-label="Title"
        />
        <span role="status" className="text-xs text-muted-foreground">
          {status}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void frameBox.current?.requestFullscreen?.()}
        >
          <Maximize2 />
          Full screen
        </Button>
        <CopyLinkButton noteId={note.id} />
        <Button asChild variant="outline" size="sm">
          <a href={raw} target="_blank" rel="noreferrer">
            <ExternalLink />
            New tab
          </a>
        </Button>
        <Button asChild variant="outline" size="sm">
          <a href={`${raw}?download=1`} download>
            <Download />
            Download
          </a>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="text-destructive"
          onClick={async () => {
            if (confirm("Delete this note?")) {
              await postJson(`/api/notes/${note.id}`, undefined, "DELETE");
              onChanged();
            }
          }}
        >
          Delete
        </Button>
      </div>
      <div ref={frameBox} className="flex min-h-0 flex-1 flex-col bg-background">
        {isPdf ? (
          <iframe
            key={src}
            src={src}
            title={title || "PDF document"}
            className="notebook-doc-frame min-h-0 w-full flex-1"
          />
        ) : (
          <iframe
            key={src}
            ref={frame}
            src={src}
            title={title || "HTML document"}
            sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads"
            referrerPolicy="no-referrer"
            className="notebook-doc-frame min-h-0 w-full flex-1"
          />
        )}
      </div>
    </div>
  );
}

function NotePlaceholder({ title, detail }: { title: string; detail: string }) {
  return (
    <div role="alert" className="mx-auto max-w-md py-24 text-center">
      <p className="text-base font-semibold">{title}</p>
      <p className="mt-2 text-sm text-muted-foreground">{detail}</p>
    </div>
  );
}

/** Clipboard over plain HTTP: the async API exists only in a secure context, so fall back. */
const copyText = async (text: string): Promise<boolean> => {
  try {
    if (window.isSecureContext && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
};

/** LOCAL PATCH (FinCAS): copies `<origin>/notebook?note=<id>`. */
function CopyLinkButton({ noteId }: { noteId: string }) {
  const [state, setState] = useState<"" | "copied" | "failed">("");
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        const url = `${window.location.origin}/notebook?note=${encodeURIComponent(noteId)}`;
        if (await copyText(url)) setState("copied");
        else {
          setState("failed");
          window.prompt("Copy this link", url);
        }
        setTimeout(() => setState(""), 1800);
      }}
    >
      <Link2 />
      {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy link"}
    </Button>
  );
}
