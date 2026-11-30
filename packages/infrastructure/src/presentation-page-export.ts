import { PDFDocument } from "pdf-lib";
import { zipSync } from "fflate";
import {
  presentationPageRenderInput,
  type PresentationDocument,
} from "@tuyile/contracts";
import { inspectPresentationPreview } from "./presentation-preview.js";

export async function exportPresentationPages(
  document: PresentationDocument,
  format: "pdf" | "images",
  readImage: (id: string) => Promise<Uint8Array>,
  signal?: AbortSignal,
) {
  const pdf = format === "pdf" ? await PDFDocument.create() : undefined;
  const images: Record<string, Uint8Array> = {};
  let totalBytes = 0;
  for (const [index, slide] of document.slides.entries()) {
    signal?.throwIfAborted();
    const input = presentationPageRenderInput(document, slide, index + 1);
    const assets = new Map<string, Uint8Array>();
    for (const material of input.materials) {
      if (material.kind === "image" && !assets.has(material.assetId))
        assets.set(material.assetId, await readImage(material.assetId));
    }
    const { bytes } = await inspectPresentationPreview(input, assets, "png");
    signal?.throwIfAborted();
    totalBytes += bytes.length;
    if (totalBytes > 50 * 1024 * 1024)
      throw new Error("PRESENTATION_EXPORT_LIMIT");
    if (pdf) {
      const image = await pdf.embedPng(bytes);
      pdf
        .addPage([960, 540])
        .drawImage(image, { x: 0, y: 0, width: 960, height: 540 });
      await pdf.flush();
    } else images[`slide-${String(index + 1).padStart(2, "0")}.png`] = bytes;
  }
  signal?.throwIfAborted();
  return pdf ? pdf.save() : zipSync(images, { level: 0 });
}
