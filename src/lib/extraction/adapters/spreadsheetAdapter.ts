import * as XLSX from "xlsx";
import { buildCanonicalDocument, RawBlockInput, RawPageInput } from "../../canonical/builder";
import { CanonicalDocument } from "../../canonical/types";
import { DocumentAdapter, DocumentExtractionError, DocumentInput } from "../types";

export class SpreadsheetDocumentAdapter implements DocumentAdapter {
  readonly id = "spreadsheet";
  readonly supportedExtensions = [".csv", ".xlsx"];
  readonly supportedMimeTypes = [
    "text/csv",
    "application/csv",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ];

  canHandle(filename: string, mimeType: string): boolean {
    const lower = filename.toLowerCase();
    return (
      lower.endsWith(".csv") ||
      lower.endsWith(".xlsx") ||
      this.supportedMimeTypes.includes(mimeType)
    );
  }

  async extract(input: DocumentInput): Promise<CanonicalDocument> {
    const lower = input.filename.toLowerCase();
    const isXlsx =
      lower.endsWith(".xlsx") ||
      input.mimeType ===
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

    if (isXlsx && (input.buffer.length < 4 || input.buffer[0] !== 0x50 || input.buffer[1] !== 0x4b)) {
      throw new DocumentExtractionError(
        `Malformed XLSX file "${input.filename}": invalid ZIP header.`,
        "MALFORMED_XLSX",
        422
      );
    }

    try {
      const workbook = XLSX.read(input.buffer, {
        type: "buffer",
        cellDates: true,
      });

      if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
        throw new DocumentExtractionError(
          `Spreadsheet "${input.filename}" contains no sheets.`,
          "EMPTY_SPREADSHEET",
          422
        );
      }

      const rawPages: RawPageInput[] = [];

      workbook.SheetNames.forEach((sheetName, idx) => {
        const sheet = workbook.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json<(string | number | boolean | null)[]>(sheet, {
          header: 1,
          defval: "",
          blankrows: false,
        });

        const blocks: RawBlockInput[] = [];
        if (workbook.SheetNames.length > 1 || isXlsx) {
          blocks.push({
            type: "heading",
            headingLevel: 2,
            text: `Sheet: ${sheetName}`,
          });
        }

        const headers =
          rows.length > 0 ? rows[0].map((cell) => String(cell ?? "").trim()) : [];

        rows.forEach((row, rowIndex) => {
          const cells = row.map((c) => String(c ?? "").trim());
          if (cells.every((c) => c === "")) return;

          if (rowIndex === 0) {
            blocks.push({
              type: "table_row",
              text: `Columns: ${cells.filter(Boolean).join(", ")}`,
            });
          } else if (headers.some(Boolean)) {
            const pairs = cells
              .map((val, colIdx) => {
                if (!val) return "";
                const colName = headers[colIdx] || `Column ${colIdx + 1}`;
                return `${colName}: ${val}`;
              })
              .filter(Boolean);
            if (pairs.length > 0) {
              blocks.push({
                type: "table_row",
                text: `${pairs.join("; ")}.`,
              });
            }
          } else {
            blocks.push({
              type: "table_row",
              text: cells.filter(Boolean).join(", "),
            });
          }
        });

        rawPages.push({
          pageNumber: idx + 1,
          status: "complete",
          extractionMethod: "native_text",
          blocks,
        });
      });

      return buildCanonicalDocument({
        filename: input.filename,
        mimeType:
          input.mimeType ||
          (isXlsx
            ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            : "text/csv"),
        format: isXlsx ? "xlsx" : "csv",
        fileSizeBytes: input.buffer.length,
        orderInProject: input.orderInProject,
        rawPages,
      });
    } catch (err) {
      if (err instanceof DocumentExtractionError) throw err;
      throw new DocumentExtractionError(
        `Failed to parse spreadsheet "${input.filename}": ${err instanceof Error ? err.message : String(err)}`,
        "MALFORMED_SPREADSHEET",
        422
      );
    }
  }
}
