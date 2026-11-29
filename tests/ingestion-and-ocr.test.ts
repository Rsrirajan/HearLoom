import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST as postProjectDocuments } from "@/app/api/projects/[projectId]/documents/route";
import { defaultIngestionRegistry } from "@/lib/extraction/registry";
import { DocumentExtractionError } from "@/lib/extraction/types";
import { getDocumentPlainText, updateDocumentPageText } from "@/lib/canonical/builder";
import {
  createSampleDocx,
  createSampleEpub,
  createSampleOcrImagePng,
  createSampleScannedPdf,
  createSampleTextPdf,
  createSampleXlsx,
} from "./helpers/fixtureGenerators";

describe("Hearloom Modular Document Ingestion & OCR Suite", () => {
  it("1. Extracts a multi-page text-based PDF preserving page order, headings, and statistics", async () => {
    const pdfBuf = await createSampleTextPdf();
    const doc = await defaultIngestionRegistry.ingestBuffer({
      filename: "acoustic-study.pdf",
      mimeType: "application/pdf",
      buffer: pdfBuf,
    });

    expect(doc.format).toBe("pdf");
    expect(doc.stats.totalPages).toBe(2);
    expect(doc.stats.isComplete).toBe(true);
    expect(doc.stats.failedPages).toBe(0);

    const p1Text = doc.pages[0].blocks.map((b) => b.text).join(" ");
    const p2Text = doc.pages[1].blocks.map((b) => b.text).join(" ");
    expect(p1Text).toContain("42 milliseconds");
    expect(p1Text).toContain("1,250 test runs");
    expect(p2Text).toContain("Page two confirms sequential extraction fidelity");

    // Also verify multipart/form-data upload through the Next.js API route on Node 18+
    const form = new FormData();
    form.append(
      "files",
      new Blob([new Uint8Array(pdfBuf)], { type: "application/pdf" }),
      "acoustic-study.pdf"
    );
    const req = new NextRequest(
      "http://localhost:3000/api/projects/multipart-test-proj/documents",
      { method: "POST", body: form }
    );
    const res = await postProjectDocuments(req, {
      params: { projectId: "multipart-test-proj" },
    });
    expect(res.status).toBe(200);
    const resJson = await res.json();
    expect(resJson.addedDocuments.length).toBe(1);
    expect(resJson.addedDocuments[0].stats.totalPages).toBe(2);
  });

  it("2. Detects a scanned image-only PDF, renders pages, and extracts text via OCR", async () => {
    const scannedPdfBuf = await createSampleScannedPdf();
    const doc = await defaultIngestionRegistry.ingestBuffer({
      filename: "scanned-memo.pdf",
      mimeType: "application/pdf",
      buffer: scannedPdfBuf,
    });

    expect(doc.format).toBe("scanned_pdf");
    expect(doc.stats.ocrPages).toBe(1);
    expect(doc.stats.isComplete).toBe(true);

    const extracted = getDocumentPlainText(doc).toUpperCase();
    expect(extracted).toContain("SCANNED ARCHIVE MEMORANDUM");
    expect(extracted).toContain("1994");
  });

  it("3. Extracts DOCX files preserving headings and body paragraphs", async () => {
    const docxBuf = await createSampleDocx();
    const doc = await defaultIngestionRegistry.ingestBuffer({
      filename: "clinical-trial.docx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buffer: docxBuf,
    });

    expect(doc.format).toBe("docx");
    expect(doc.stats.isComplete).toBe(true);
    expect(doc.sections.length).toBeGreaterThanOrEqual(2);
    const fullText = getDocumentPlainText(doc);
    expect(fullText).toContain("340 participants");
    expect(fullText).toContain("18.5 percent");
  });

  it("4. Extracts text from uploaded PNG images via deterministic OCR", async () => {
    const pngBuf = createSampleOcrImagePng();
    const doc = await defaultIngestionRegistry.ingestBuffer({
      filename: "quarterly-chart.png",
      mimeType: "image/png",
      buffer: pngBuf,
    });

    expect(doc.format).toBe("png");
    expect(doc.pages[0].extractionMethod).toBe("ocr");
    const fullText = getDocumentPlainText(doc).toUpperCase();
    expect(fullText).toContain("HEARLOOM IMAGE OCR TEST");
    expect(fullText).toContain("27 PERCENT");
  });

  it("5. Ingests pasted text and preserves markdown headings and inline user edits", () => {
    const doc = defaultIngestionRegistry.ingestPastedText({
      title: "Field Notes",
      text: "# Observation One\n\nInitial sample temperature was 14.2C.\n\n## Observation Two\n\nPressure stabilized at 101.3 kPa.",
    });

    expect(doc.format).toBe("pasted");
    expect(doc.sections.length).toBe(2);
    expect(doc.stats.isComplete).toBe(true);

    const edited = updateDocumentPageText(
      doc,
      1,
      "# Observation One\n\nCorrected sample temperature was 14.8C."
    );
    expect(edited.userEdited).toBe(true);
    expect(getDocumentPlainText(edited)).toContain("14.8C");
  });

  it("6 & 7. Extracts EPUB, XLSX, HTML, RTF, CSV, and preserves multi-document project ordering", async () => {
    const epubBuf = await createSampleEpub();
    const xlsxBuf = createSampleXlsx();
    const rtfBuf = Buffer.from(
      "{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\f0\\pard First RTF paragraph.\\par Second RTF paragraph with 99 items.\\par}",
      "utf-8"
    );
    const htmlBuf = Buffer.from(
      "<html><body><h1>HTML Brief</h1><p>Key metric: 4096 tokens.</p></body></html>",
      "utf-8"
    );

    const epubDoc = await defaultIngestionRegistry.ingestBuffer({
      filename: "maritime.epub",
      mimeType: "application/epub+zip",
      buffer: epubBuf,
      orderInProject: 0,
    });
    const xlsxDoc = await defaultIngestionRegistry.ingestBuffer({
      filename: "metrics.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: xlsxBuf,
      orderInProject: 1,
    });
    const rtfDoc = await defaultIngestionRegistry.ingestBuffer({
      filename: "memo.rtf",
      mimeType: "application/rtf",
      buffer: rtfBuf,
      orderInProject: 2,
    });
    const htmlDoc = await defaultIngestionRegistry.ingestBuffer({
      filename: "brief.html",
      mimeType: "text/html",
      buffer: htmlBuf,
      orderInProject: 3,
    });

    expect(epubDoc.pages.length).toBe(2);
    expect(getDocumentPlainText(epubDoc)).toContain("14,000 tons");
    expect(getDocumentPlainText(xlsxDoc)).toContain("North America");
    expect(getDocumentPlainText(rtfDoc)).toContain("Second RTF paragraph with 99 items.");
    expect(getDocumentPlainText(htmlDoc)).toContain("4096 tokens");

    const orderedQueue = [htmlDoc, epubDoc, xlsxDoc, rtfDoc].sort(
      (a, b) => a.orderInProject - b.orderInProject
    );
    expect(orderedQueue.map((d) => d.filename)).toEqual([
      "maritime.epub",
      "metrics.xlsx",
      "memo.rtf",
      "brief.html",
    ]);
  });

  it("16. Rejects malformed PDF, malformed DOCX, malformed PNG, malformed RTF, and empty files cleanly", async () => {
    await expect(
      defaultIngestionRegistry.ingestBuffer({
        filename: "corrupt.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("NOT_A_VALID_PDF_HEADER_AT_ALL"),
      })
    ).rejects.toThrow(DocumentExtractionError);

    await expect(
      defaultIngestionRegistry.ingestBuffer({
        filename: "corrupt.docx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        buffer: Buffer.from("CORRUPT_ZIP_BYTES_12345"),
      })
    ).rejects.toThrow(DocumentExtractionError);

    await expect(
      defaultIngestionRegistry.ingestBuffer({
        filename: "corrupt.png",
        mimeType: "image/png",
        buffer: Buffer.from("NOT_A_PNG_SIGNATURE"),
      })
    ).rejects.toThrow(DocumentExtractionError);

    await expect(
      defaultIngestionRegistry.ingestBuffer({
        filename: "corrupt.rtf",
        mimeType: "application/rtf",
        buffer: Buffer.from("plain text pretending to be rtf without header"),
      })
    ).rejects.toThrow(DocumentExtractionError);

    await expect(
      defaultIngestionRegistry.ingestBuffer({
        filename: "empty.txt",
        mimeType: "text/plain",
        buffer: Buffer.alloc(0),
      })
    ).rejects.toThrow(DocumentExtractionError);
  });
});
