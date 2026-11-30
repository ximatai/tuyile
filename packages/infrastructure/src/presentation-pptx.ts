import PptxGenJS from "pptxgenjs";
import {
  presentationDocument,
  type PresentationDocument,
} from "@tuyile/contracts";
import {
  chartColors,
  describeSlideEvidence,
  layoutPresentationSlide,
  presentationSize,
} from "@tuyile/contracts";

type Image = {
  bytes: Uint8Array;
  mime: "image/png" | "image/jpeg";
  width: number;
  height: number;
};

export async function exportPresentationPptx(
  title: string,
  input: PresentationDocument,
  readAuthorizedImage: (assetId: string) => Promise<Image>,
) {
  const document = presentationDocument.parse(input);
  if (!document.slides.length) throw new Error("PRESENTATION_EMPTY");
  const presentation = new PptxGenJS();
  presentation.defineLayout({ name: "Tuyile 16:9", ...presentationSize });
  presentation.layout = "Tuyile 16:9";
  presentation.title = title;
  const lang =
    /\p{Script=Han}/u.test(title) ||
    document.slides.some((page) =>
      [page.title, ...page.body, page.notes ?? ""].some((text) =>
        /\p{Script=Han}/u.test(text),
      ),
    )
      ? "zh-CN"
      : "en-US";
  const assets = new Map(
    document.materials.flatMap((material) =>
      material.kind === "image" ? [[material.id, material.assetId]] : [],
    ),
  );
  const images = new Map<string, Image>();
  let imageBytes = 0;
  for (const [index, page] of document.slides.entries()) {
    const slide = presentation.addSlide();
    const layout = layoutPresentationSlide(page, index + 1, document);
    slide.background = { color: layout.background };
    for (const element of layout.elements) {
      if (element.kind === "fill") {
        slide.addShape(presentation.ShapeType.rect, {
          ...element.box,
          line: { transparency: 100 },
          fill: { color: element.color },
        });
        continue;
      }
      if (element.kind === "text") {
        slide.addText(element.text, {
          ...element.box,
          fontSize: element.fontSize,
          lang,
          color: element.color,
          bold: element.bold,
          align: element.align,
          margin: 0,
          valign: "top",
          fit: "shrink",
        });
        continue;
      }
      if (element.kind === "chart") {
        const appearance = element.appearance;
        const decimalPart =
          appearance?.decimals === undefined
            ? ".######"
            : appearance.decimals > 0
              ? "." + "0".repeat(appearance.decimals)
              : "";
        const numberFormat =
          appearance?.decimals !== undefined ||
          appearance?.unit === "percent-points" ||
          appearance?.pointLabels
            ? `0${decimalPart}${appearance.unit === "percent-points" ? '"%"' : ""}`
            : undefined;
        slide.addChart(
          element.type === "bar"
            ? presentation.ChartType.bar
            : presentation.ChartType.line,
          element.data.series.map((entry) => ({
            name: entry.name,
            values: entry.values,
            labels: element.data.labels,
          })),
          {
            ...element.box,
            barDir: "col",
            chartColors: appearance?.seriesColor
              ? [
                  appearance.seriesColor,
                  ...chartColors.slice(1, element.data.series.length),
                ]
              : chartColors,
            ...(appearance?.axis && {
              valAxisMinVal: appearance.axis.min,
              valAxisMaxVal: appearance.axis.max,
              valAxisMajorUnit: appearance.axis.step,
            }),
            ...(numberFormat && {
              valAxisLabelFormatCode: numberFormat,
              dataLabelFormatCode: numberFormat,
            }),
            ...(appearance?.pointLabels && {
              showValue: true,
              dataLabelPosition: element.type === "bar" ? "inEnd" : "t",
              dataLabelFontSize: 10,
            }),
            ...(appearance?.lineWidth && { lineSize: appearance.lineWidth }),
            showLegend: element.data.series.length > 1,
            legendPos: "b",
            showTitle: false,
            catAxisLabelFontSize: 10,
            valAxisLabelFontSize: 10,
            lang,
          },
        );
        continue;
      }
      const assetId = assets.get(element.sourceId);
      if (!assetId) throw new Error("PRESENTATION_IMAGE_UNAVAILABLE");
      let image = images.get(assetId);
      if (!image) {
        image = await readAuthorizedImage(assetId);
        images.set(assetId, image);
      }
      imageBytes += image.bytes.length;
      if (imageBytes > 50 * 1024 * 1024)
        throw new Error("PRESENTATION_EXPORT_LIMIT");
      if (
        !image.bytes.length ||
        image.width <= 0 ||
        image.height <= 0 ||
        !Number.isFinite(image.width) ||
        !Number.isFinite(image.height)
      )
        throw new Error("PRESENTATION_IMAGE_UNAVAILABLE");
      const data = `${image.mime};base64,${Buffer.from(image.bytes).toString("base64")}`;
      const { x, y, w, h } = element.box;
      const scale = Math.min(w / image.width, h / image.height);
      const width = image.width * scale;
      const height = image.height * scale;
      slide.addImage({
        data,
        x: x + (w - width) / 2,
        y: y + (h - height) / 2,
        w: width,
        h: height,
      });
    }
    const citations = document.materials
      .filter((material) => page.sourceIds.includes(material.id))
      .map((item) => item.label);
    const notes = [
      page.notes,
      ...(page.expression
        ? describeSlideEvidence(page.expression, document.materials)
        : []),
      ...(page.expression?.gaps ?? []).map((gap) => `待补证据：${gap}`),
      citations.length ? `素材来源：${citations.join("、")}` : undefined,
    ]
      .filter(Boolean)
      .join("\n\n");
    if (notes) slide.addNotes(notes);
  }
  return new Uint8Array(
    (await presentation.write({
      outputType: "arraybuffer",
      compression: true,
    })) as ArrayBuffer,
  );
}
