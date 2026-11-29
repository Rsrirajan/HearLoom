import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import { createCanvas } from "@napi-rs/canvas";
import JSZip from "jszip";
import * as XLSX from "xlsx";

export async function createSampleTextPdf(): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const bodyFont = await pdfDoc.embedFont(StandardFonts.Helvetica);

  const page1 = pdfDoc.addPage([612, 792]);
  page1.drawText("Section One: Acoustic Signal Architecture", {
    x: 50,
    y: 720,
    size: 18,
    font: boldFont,
    color: rgb(0, 0, 0),
  });
  page1.drawText(
    "This first page documents baseline latency of 42 milliseconds across 1,250 test runs.",
    {
      x: 50,
      y: 685,
      size: 11,
      font: bodyFont,
      color: rgb(0, 0, 0),
    }
  );
  page1.drawText(
    "Every word on page one must remain intact in canonical document order.",
    {
      x: 50,
      y: 665,
      size: 11,
      font: bodyFont,
      color: rgb(0, 0, 0),
    }
  );

  const page2 = pdfDoc.addPage([612, 792]);
  page2.drawText("Section Two: Long-Form Verification", {
    x: 50,
    y: 720,
    size: 18,
    font: boldFont,
    color: rgb(0, 0, 0),
  });
  page2.drawText(
    "Page two confirms sequential extraction fidelity with zero omitted passages.",
    {
      x: 50,
      y: 685,
      size: 11,
      font: bodyFont,
      color: rgb(0, 0, 0),
    }
  );

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

export function createSampleOcrImagePng(
  lines: string[] = [
    "HEARLOOM IMAGE OCR TEST",
    "Quarterly Revenue Growth 27 Percent",
    "Verified Deterministic Extraction",
  ]
): Buffer {
  const canvas = createCanvas(1100, 420);
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "#000000";
  ctx.font = "bold 40px Helvetica, Arial, sans-serif";
  lines.forEach((line, idx) => {
    ctx.fillText(line, 60, 100 + idx * 90);
  });

  return canvas.toBuffer("image/png");
}

/**
 * Creates a genuine image-only scanned PDF containing NO selectable text operators —
 * only an embedded rasterized PNG page image — forcing scanned-PDF detection + OCR.
 */
export async function createSampleScannedPdf(): Promise<Buffer> {
  const pngBytes = createSampleOcrImagePng([
    "SCANNED ARCHIVE MEMORANDUM",
    "Archival Sample 1994 Batch 88",
    "Optical Character Recognition Active",
  ]);

  const pdfDoc = await PDFDocument.create();
  const pngImage = await pdfDoc.embedPng(pngBytes);
  const page = pdfDoc.addPage([792, 400]);
  page.drawImage(pngImage, {
    x: 20,
    y: 20,
    width: 752,
    height: 360,
  });

  const pdfBytes = await pdfDoc.save();
  return Buffer.from(pdfBytes);
}

export async function createSampleDocx(): Promise<Buffer> {
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            text: "Clinical Trial Protocol Summary",
            heading: HeadingLevel.HEADING_1,
          }),
          new Paragraph({
            children: [
              new TextRun(
                "Cohort alpha enrolled 340 participants across four regional hospitals in 2025."
              ),
            ],
          }),
          new Paragraph({
            text: "Secondary Endpoints",
            heading: HeadingLevel.HEADING_2,
          }),
          new Paragraph({
            children: [
              new TextRun(
                "Median recovery time improved by 18.5 percent without adverse events."
              ),
            ],
          }),
        ],
      },
    ],
  });

  return Packer.toBuffer(doc);
}

export async function createSampleEpub(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file("mimetype", "application/epub+zip");
  zip.file(
    "META-INF/container.xml",
    `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`
  );
  zip.file(
    "OEBPS/content.opf",
    `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="BookId">
  <manifest>
    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="ch1"/>
    <itemref idref="ch2"/>
  </spine>
</package>`
  );
  zip.file(
    "OEBPS/ch1.xhtml",
    `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><body>
  <h1>Chapter One: Maritime Trade</h1>
  <p>Merchant vessels carried 14,000 tons of grain across the strait.</p>
</body></html>`
  );
  zip.file(
    "OEBPS/ch2.xhtml",
    `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><body>
  <h1>Chapter Two: Harbor Tariffs</h1>
  <p>Harbor duties remained fixed at three percent for twelve years.</p>
</body></html>`
  );

  return zip.generateAsync({ type: "nodebuffer" });
}

export function createSampleXlsx(): Buffer {
  const wb = XLSX.utils.book_new();
  const rows = [
    ["Region", "Units", "Margin"],
    ["North America", 4200, "34%"],
    ["Europe", 3150, "29%"],
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, "RegionalMetrics");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
