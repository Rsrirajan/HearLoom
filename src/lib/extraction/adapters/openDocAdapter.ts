import JSZip from "jszip";
import { parseDocument } from "htmlparser2";
import { findAll, textContent } from "domutils";
import type { Element } from "domhandler";
import { buildCanonicalDocument, RawBlockInput, RawPageInput } from "../../canonical/builder";
import { CanonicalDocument } from "../../canonical/types";
import { DocumentAdapter, DocumentExtractionError, DocumentInput } from "../types";

export class OpenDocumentAdapter implements DocumentAdapter {
  readonly id = "opendoc";
  readonly supportedExtensions = [".odt", ".pptx"];
  readonly supportedMimeTypes = [
    "application/vnd.oasis.opendocument.text",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ];

  canHandle(filename: string, mimeType: string): boolean {
    const lower = filename.toLowerCase();
    return (
      lower.endsWith(".odt") ||
      lower.endsWith(".pptx") ||
      this.supportedMimeTypes.includes(mimeType)
    );
  }

  async extract(input: DocumentInput): Promise<CanonicalDocument> {
    const lower = input.filename.toLowerCase();
    const isPptx =
      lower.endsWith(".pptx") ||
      input.mimeType ===
        "application/vnd.openxmlformats-officedocument.presentationml.presentation";

    let zip: JSZip;
    try {
      zip = await JSZip.loadAsync(input.buffer);
    } catch (err) {
      throw new DocumentExtractionError(
        `Malformed ${isPptx ? "PPTX" : "ODT"} archive "${input.filename}": ${err instanceof Error ? err.message : String(err)}`,
        isPptx ? "MALFORMED_PPTX" : "MALFORMED_ODT",
        422
      );
    }

    if (isPptx) {
      return this.extractPptx(zip, input);
    }
    return this.extractOdt(zip, input);
  }

  private async extractOdt(zip: JSZip, input: DocumentInput): Promise<CanonicalDocument> {
    const contentFile = zip.file("content.xml");
    if (!contentFile) {
      throw new DocumentExtractionError(
        `Malformed ODT "${input.filename}": missing content.xml.`,
        "MALFORMED_ODT",
        422
      );
    }

    const xml = await contentFile.async("string");
    const doc = parseDocument(xml, { xmlMode: true });
    const nodes = findAll(
      (el): el is Element =>
        el.type === "tag" && (el.name === "text:h" || el.name === "text:p"),
      doc.children
    );

    const blocks: RawBlockInput[] = [];
    for (const node of nodes) {
      const txt = textContent(node).replace(/\s+/g, " ").trim();
      if (!txt) continue;
      if (node.name === "text:h") {
        const lvl = Math.min(6, Math.max(1, Number(node.attribs?.["text:outline-level"] ?? 2))) as
          | 1
          | 2
          | 3
          | 4
          | 5
          | 6;
        blocks.push({ type: "heading", headingLevel: lvl, text: txt });
      } else {
        blocks.push({ type: "paragraph", text: txt });
      }
    }

    return buildCanonicalDocument({
      filename: input.filename,
      mimeType: input.mimeType || "application/vnd.oasis.opendocument.text",
      format: "odt",
      fileSizeBytes: input.buffer.length,
      orderInProject: input.orderInProject,
      rawPages: [
        {
          pageNumber: 1,
          status: "complete",
          extractionMethod: "native_text",
          blocks,
        },
      ],
    });
  }

  private async extractPptx(zip: JSZip, input: DocumentInput): Promise<CanonicalDocument> {
    const slidePaths = Object.keys(zip.files)
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort((a, b) => {
        const numA = Number(/slide(\d+)\.xml/i.exec(a)?.[1] ?? 0);
        const numB = Number(/slide(\d+)\.xml/i.exec(b)?.[1] ?? 0);
        return numA - numB;
      });

    if (slidePaths.length === 0) {
      throw new DocumentExtractionError(
        `Malformed PPTX "${input.filename}": no slides found in presentation.`,
        "MALFORMED_PPTX",
        422
      );
    }

    const rawPages: RawPageInput[] = [];

    for (let i = 0; i < slidePaths.length; i += 1) {
      const slideNum = i + 1;
      try {
        const xml = await zip.file(slidePaths[i])!.async("string");
        const doc = parseDocument(xml, { xmlMode: true });
        const paragraphs = findAll(
          (el): el is Element => el.type === "tag" && el.name === "a:p",
          doc.children
        );

        const blocks: RawBlockInput[] = [];
        let isFirstTextOnSlide = true;
        for (const p of paragraphs) {
          const runs = findAll(
            (el): el is Element => el.type === "tag" && el.name === "a:t",
            p.children
          );
          const line = runs.map((r) => textContent(r)).join("").replace(/\s+/g, " ").trim();
          if (!line) continue;
          if (isFirstTextOnSlide) {
            blocks.push({
              type: "heading",
              headingLevel: 2,
              text: `Slide ${slideNum}: ${line}`,
            });
            isFirstTextOnSlide = false;
          } else {
            blocks.push({ type: "paragraph", text: line });
          }
        }

        rawPages.push({
          pageNumber: slideNum,
          status: "complete",
          extractionMethod: "native_text",
          blocks,
        });
      } catch (err) {
        rawPages.push({
          pageNumber: slideNum,
          status: "failed",
          extractionMethod: "failed",
          errorMessage: `Failed to parse slide ${slideNum}: ${err instanceof Error ? err.message : String(err)}`,
          blocks: [],
        });
      }
    }

    return buildCanonicalDocument({
      filename: input.filename,
      mimeType:
        input.mimeType ||
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      format: "pptx",
      fileSizeBytes: input.buffer.length,
      orderInProject: input.orderInProject,
      rawPages,
    });
  }
}
