"use client";

/**
 * LOCAL PATCH (FinCAS): the investor tearsheet inside Reports.
 *
 * The report itself is FinCAS's (`libs/journalexport/tearsheet.py`), written beside the
 * journal's pages after every session as `tearsheet[-YYYY-MM][-vi].html`, with its own
 * edition dropdown and print button. This tab frames it rather than re-drawing it, so the
 * tab and the PDF an investor receives are the same document.
 */
import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";

export function TearsheetFrame() {
  const [lang, setLang] = useState<"en" | "vi">("en");
  const src = lang === "vi" ? "/tearsheet-vi.html" : "/tearsheet.html";
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant={lang === "en" ? "secondary" : "ghost"} onClick={() => setLang("en")}>
          English
        </Button>
        <Button size="sm" variant={lang === "vi" ? "secondary" : "ghost"} onClick={() => setLang("vi")}>
          Tiếng Việt
        </Button>
        <p className="text-xs text-muted-foreground">
          The live account&apos;s monthly report. Choose a past month in the report&apos;s own menu; print from it to save a PDF.
        </p>
        <a className="ml-auto inline-flex items-center gap-1 text-xs underline" href={src} target="_blank" rel="noreferrer">
          Open full page <ExternalLink className="h-3 w-3" />
        </a>
      </div>
      <iframe
        key={src}
        src={src}
        title="FinCAS tearsheet"
        className="h-[2520px] w-full rounded-lg border bg-muted"
      />
    </div>
  );
}
