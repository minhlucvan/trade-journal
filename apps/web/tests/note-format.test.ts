import { describe, expect, it } from "vitest";
import {
  contentProblem,
  decodePdf,
  formatForFilename,
  isNoteFormat,
  PDF_DATA_PREFIX,
} from "@/lib/note-format";

describe("note formats (FinCAS)", () => {
  it("accepts the three formats and nothing else", () => {
    expect(["markdown", "html", "pdf"].every(isNoteFormat)).toBe(true);
    expect(isNoteFormat("MARKDOWN")).toBe(false);
    expect(isNoteFormat(undefined)).toBe(false);
  });
  it("refuses a pdf note whose content is not a pdf data URL", () => {
    expect(contentProblem("pdf", "hello")).not.toBeNull();
    expect(contentProblem("pdf", PDF_DATA_PREFIX + "JVBERi0=")).toBeNull();
    expect(contentProblem("html", "<html></html>")).toBeNull();
    expect(contentProblem("markdown", "data:application/pdf;base64,x")).toBeNull();
  });
  it("decodes the pdf bytes", () => {
    const bytes = decodePdf(PDF_DATA_PREFIX + Buffer.from("%PDF-1.4").toString("base64"));
    expect(bytes?.toString()).toBe("%PDF-1.4");
    expect(decodePdf("not a data url")).toBeNull();
  });
  it("maps an upload's extension to a format", () => {
    expect(formatForFilename("a.MD")).toBe("markdown");
    expect(formatForFilename("book.html")).toBe("html");
    expect(formatForFilename("x.y.pdf")).toBe("pdf");
    expect(formatForFilename("x.docx")).toBeNull();
  });
});

describe("sandbox storage shim (FinCAS)", () => {
  it("goes after <head>, never ahead of the doctype", async () => {
    const { withSandboxShim } = await import("@/lib/note-format");
    const a = withSandboxShim("<!doctype html><html><head><title>x</title></head></html>");
    expect(a.startsWith("<!doctype html><html><head><script>")).toBe(true);
    const b = withSandboxShim("<!DOCTYPE html><p>hi</p>");
    expect(b.startsWith("<!DOCTYPE html><script>")).toBe(true);
    expect(withSandboxShim("<p>x</p>").startsWith("<script>")).toBe(true);
  });
});
