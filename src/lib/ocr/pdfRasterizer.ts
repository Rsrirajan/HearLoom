import { createCanvas, Canvas, Image, SKRSContext2D } from "@napi-rs/canvas";

// Ensure PDF.js can decode embedded image streams in Node using @napi-rs/canvas Image
if (typeof (globalThis as Record<string, unknown>).Image === "undefined") {
  (globalThis as Record<string, unknown>).Image = Image;
}

export interface CanvasAndContext {
  canvas: Canvas | null;
  context: SKRSContext2D | null;
}

export class SafeNodeCanvasFactory {
  create(width: number, height: number): CanvasAndContext {
    const safeW = Math.max(1, Math.ceil(width));
    const safeH = Math.max(1, Math.ceil(height));
    const canvas = createCanvas(safeW, safeH);
    const context = canvas.getContext("2d");
    return { canvas, context };
  }

  reset(canvasAndContext: CanvasAndContext, width: number, height: number): void {
    if (!canvasAndContext.canvas) return;
    canvasAndContext.canvas.width = Math.max(1, Math.ceil(width));
    canvasAndContext.canvas.height = Math.max(1, Math.ceil(height));
  }

  destroy(canvasAndContext: CanvasAndContext): void {
    // Release references cleanly without resizing @napi-rs/canvas while context is attached
    canvasAndContext.canvas = null;
    canvasAndContext.context = null;
  }
}

/**
 * Renders a PDF.js page proxy to a high-contrast PNG buffer for scanned-document OCR.
 */
export async function renderPdfPageToPng(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pdfPage: any,
  scale = 2.0,
  canvasFactory = new SafeNodeCanvasFactory()
): Promise<Buffer> {
  const viewport = pdfPage.getViewport({ scale });
  const target = canvasFactory.create(viewport.width, viewport.height);
  const canvas = target.canvas!;
  const context = target.context!;

  // Fill opaque white background so transparent PDFs OCR cleanly
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);

  await pdfPage.render({
    canvasContext: context,
    viewport,
    canvasFactory,
  }).promise;

  const pngBuffer = canvas.toBuffer("image/png");
  canvasFactory.destroy(target);
  return pngBuffer;
}
