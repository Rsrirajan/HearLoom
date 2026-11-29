import JSZip from "jszip";
import path from "path";
import { parseDocument } from "htmlparser2";
import { findAll } from "domutils";
import type { Element } from "domhandler";
import { buildCanonicalDocument, RawPageInput } from "../../canonical/builder";
import { CanonicalDocument } from "../../canonical/types";
import { htmlToRawBlocks } from "../domHelper";
import { DocumentAdapter, DocumentExtractionError, DocumentInput } from "../types";

export class EpubDocumentAdapter implements DocumentAdapter {
  readonly id = "epub";
  readonly supportedExtensions = [".epub"];
  readonly supportedMimeTypes = ["application/epub+zip"];

  canHandle(filename: string, mimeType: string): boolean {
    const lower = filename.toLowerCase();
    return lower.endsWith(".epub") || mimeType === "application/epub+zip";
  }

  async extract(input: DocumentInput): Promise<CanonicalDocument> {
    let zip: JSZip;
    try {
      zip = await JSZip.loadAsync(input.buffer);
    } catch (err) {
      throw new DocumentExtractionError(
        `Malformed EPUB archive "${input.filename}": ${err instanceof Error ? err.message : String(err)}`,
        "MALFORMED_EPUB",
        422
      );
    }

    const containerFile = zip.file("META-INF/container.xml");
    if (!containerFile) {
      throw new DocumentExtractionError(
        `Malformed EPUB "${input.filename}": missing META-INF/container.xml.`,
        "MALFORMED_EPUB",
        422
      );
    }

    const containerXml = await containerFile.async("string");
    const containerDoc = parseDocument(containerXml, { xmlMode: true });
    const rootfiles = findAll(
      (elem): elem is Element => elem.type === "tag" && elem.name.endsWith("rootfile"),
      containerDoc.children
    );
    const opfPath = rootfiles[0]?.attribs?.["full-path"];
    if (!opfPath || !zip.file(opfPath)) {
      throw new DocumentExtractionError(
        `Malformed EPUB "${input.filename}": missing OPF package descriptor.`,
        "MALFORMED_EPUB",
        422
      );
    }

    const opfDir = path.posix.dirname(opfPath);
    const opfXml = await zip.file(opfPath)!.async("string");
    const opfDoc = parseDocument(opfXml, { xmlMode: true });

    const manifestItems = new Map<string, string>();
    for (const item of findAll(
      (el): el is Element => el.type === "tag" && el.name.endsWith("item"),
      opfDoc.children
    )) {
      const id = item.attribs?.id;
      const href = item.attribs?.href;
      if (id && href) {
        const resolved = opfDir === "." ? href : path.posix.normalize(`${opfDir}/${href}`);
        manifestItems.set(id, decodeURIComponent(resolved.split("#")[0]));
      }
    }

    const spineRefs = findAll(
      (el): el is Element => el.type === "tag" && el.name.endsWith("itemref"),
      opfDoc.children
    )
      .map((el) => el.attribs?.idref)
      .filter(Boolean);

    const rawPages: RawPageInput[] = [];
    let chapterIndex = 1;

    for (const idref of spineRefs) {
      const chapterPath = manifestItems.get(idref);
      if (!chapterPath) continue;
      const fileEntry = zip.file(chapterPath);
      if (!fileEntry) continue;

      try {
        const xhtml = await fileEntry.async("string");
        const blocks = htmlToRawBlocks(xhtml, true);
        if (blocks.length > 0) {
          rawPages.push({
            pageNumber: chapterIndex,
            status: "complete",
            extractionMethod: "native_text",
            blocks,
          });
          chapterIndex += 1;
        }
      } catch (chapterErr) {
        rawPages.push({
          pageNumber: chapterIndex,
          status: "failed",
          extractionMethod: "failed",
          errorMessage: `Failed to read EPUB spine item "${chapterPath}": ${chapterErr instanceof Error ? chapterErr.message : String(chapterErr)}`,
          blocks: [],
        });
        chapterIndex += 1;
      }
    }

    return buildCanonicalDocument({
      filename: input.filename,
      mimeType: input.mimeType || "application/epub+zip",
      format: "epub",
      fileSizeBytes: input.buffer.length,
      orderInProject: input.orderInProject,
      rawPages,
    });
  }
}
