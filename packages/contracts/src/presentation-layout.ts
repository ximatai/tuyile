import {
  mainImageEvidence,
  readExpressionCell,
} from "./presentation-expression.js";
import {
  needsTextureRepair,
  readPresentationChart,
  deliveryHeadingBox,
  deliveryMetricsBox,
  deliveryEvidenceBox,
  hasDeliveryEvidence,
  usesOriginalProjection,
} from "./presentation.js";
import type {
  PresentationDocument,
  PresentationSlide,
  PresentationChartAppearance,
} from "./presentation.js";

export const presentationSize = { width: 13.333333, height: 7.5 };
export type SlideBox = { x: number; y: number; w: number; h: number };
export type SlideElement =
  | { kind: "fill"; color: string; box: SlideBox }
  | { kind: "image"; sourceId: string; box: SlideBox }
  | {
      kind: "chart";
      type: "bar" | "line";
      appearance?: PresentationChartAppearance;
      data: NonNullable<ReturnType<typeof readPresentationChart>>;
      box: SlideBox;
    }
  | {
      kind: "text";
      text: string;
      box: SlideBox;
      fontSize: number;
      color: string;
      bold?: boolean;
      align?: "left" | "center" | "right";
    };

const textColumns = (text: string) =>
  [...text].reduce(
    (count, character) =>
      count + (character.codePointAt(0)! > 0x2ff ? 1 : 0.59),
    0,
  );

const visualCaption = { x: 0.78, y: 6.28, w: 11.7, h: 0.65 };
const visualCaptionSize = 17;

const palettes = {
  engineering: {
    light: "FFFFFF",
    dark: "112D50",
    ink: "122949",
    secondary: "273D56",
    tint: "E1EEFF",
  },
  warm: {
    light: "FFF9ED",
    dark: "522F22",
    ink: "4A2C20",
    secondary: "603E31",
    tint: "F7E6D3",
  },
  forest: {
    light: "F4FAF1",
    dark: "183B32",
    ink: "173D33",
    secondary: "284C41",
    tint: "E0F1E5",
  },
};

function slideBoxFromPercent({ x, y, w, h }: SlideBox): SlideBox {
  return {
    x: (x * presentationSize.width) / 100,
    y: (y * presentationSize.height) / 100,
    w: (w * presentationSize.width) / 100,
    h: (h * presentationSize.height) / 100,
  };
}

export function layoutPresentationSlide(
  slide: PresentationSlide,
  page: number,
  design?: Pick<PresentationDocument, "style" | "materials">,
) {
  const palette = palettes[design?.style ?? "engineering"];
  const imageEvidence = mainImageEvidence(slide);
  const imageScope =
    slide.layout === "image-right" ? imageEvidence?.scope : undefined;
  const followUpSource = design?.materials.find(
    (material) => material.id === imageEvidence?.followUpSourceId,
  );
  const labelCharacters = followUpSource && [
    ...followUpSource.label.replace(/\s+/g, " "),
  ];
  const followUpLabel =
    labelCharacters &&
    (labelCharacters.length > 14
      ? labelCharacters.slice(0, 13).join("") + "…"
      : labelCharacters.join(""));
  const followUpScope = imageEvidence?.followUpScope;
  const scopeCaption =
    imageScope &&
    (followUpLabel
      ? followUpScope
        ? `图示范围：${imageScope}\n后续：${followUpScope} · ${followUpLabel}`
        : `图示范围：${imageScope} · 后续依据：${followUpLabel}`
      : imageScope);
  if (slide.fullPageSourceId) {
    const elements: SlideElement[] = [
      {
        kind: "image",
        sourceId: slide.fullPageSourceId,
        box: {
          x: 0,
          y: 0,
          w: presentationSize.width,
          h: presentationSize.height,
        },
      },
    ];
    for (const region of slide.nativeRegions ?? []) {
      if (region.sourceBox && !needsTextureRepair(region))
        elements.push({
          kind: "fill",
          color: region.sourceBackground ?? region.background,
          box: slideBoxFromPercent(region.sourceBox),
        });
    }
    if (
      slide.protectedVisual &&
      hasDeliveryEvidence(slide) &&
      slide.imageSourceId
    ) {
      const box = slideBoxFromPercent(deliveryEvidenceBox);
      elements.push(
        { kind: "fill", color: palette.light, box },
        {
          kind: "image",
          sourceId: slide.imageSourceId,
          box: scopeCaption ? { ...box, h: box.h - 0.95 } : box,
        },
      );
      if (scopeCaption)
        elements.push({
          kind: "text",
          text: scopeCaption,
          color: palette.ink,
          fontSize: 10,
          box: {
            x: box.x + 0.09,
            y: box.y + box.h - 0.88,
            w: box.w - 0.18,
            h: 0.78,
          },
        });
    }
    if (slide.nativeMetrics) {
      elements.push(
        {
          kind: "fill",
          color: palette.light,
          box: slideBoxFromPercent(deliveryMetricsBox),
        },
        ...(layoutEvidenceFocus(
          { ...slide, body: [] },
          design?.materials ?? [],
          palette,
        ) ?? []),
      );
    }
    if (slide.protectedVisual && slide.deliveryText) {
      const box = slideBoxFromPercent(deliveryHeadingBox);
      elements.push(
        { kind: "fill", color: palette.dark, box },
        {
          kind: "text",
          text: slide.deliveryText.quote,
          color: "FFFFFF",
          bold: true,
          fontSize: textColumns(slide.deliveryText.quote) > 43 ? 15 : 20,
          box: { x: 0.47, y: 0.23, w: 12.35, h: 0.7 },
        },
      );
    }
    for (const region of slide.nativeRegions ?? []) {
      const box = slideBoxFromPercent(region.box);
      if (needsTextureRepair(region)) continue;
      if (region.kind !== "text" || !region.texturedBackground)
        elements.push({ kind: "fill", color: region.background, box });
      if (region.kind === "text") {
        elements.push({
          kind: "text",
          text: region.text,
          fontSize: region.fontSize,
          color: region.color,
          align: region.align,
          bold: region.bold,
          box,
        });
      } else {
        const source = design?.materials.find(
          (material) => material.id === region.chart.sourceId,
        );
        const data =
          source?.kind === "data" &&
          readPresentationChart(region.chart, source.rows);
        if (data)
          elements.push({
            kind: "chart",
            type: region.chart.type,
            appearance: region.appearance,
            data,
            box,
          });
      }
    }
    return { background: palette.light, elements };
  }
  if (usesOriginalProjection(slide) && slide.imageSourceId) {
    const body = slide.body.join("\n\n");
    const elements: SlideElement[] = [
      {
        kind: "text",
        text: slide.deliveryText?.quote ?? slide.title,
        fontSize: 25,
        bold: true,
        color: palette.ink,
        box: { x: 0.3, y: 0.12, w: 12.7, h: 0.82 },
      },
      {
        kind: "image",
        sourceId: slide.imageSourceId,
        box: {
          x: 0.3,
          y: 1,
          w: body ? 9.7 : 12.73,
          h: scopeCaption ? 5.68 : 6.18,
        },
      },
    ];
    if (body)
      elements.push({
        kind: "text",
        text: body,
        fontSize: 18,
        color: palette.secondary,
        box: { x: 10.2, y: 1.05, w: 2.85, h: 5.53 },
      });
    if (scopeCaption)
      elements.push({
        kind: "text",
        text: scopeCaption,
        fontSize: 13,
        color: palette.secondary,
        box: { x: 0.3, y: 6.74, w: 12.72, h: 0.65 },
      });
    return { background: palette.light, elements };
  }
  const cover = slide.layout === "cover";
  const section = slide.layout === "section";
  const dark = cover || section;
  const image = slide.imageSourceId;
  const chart = slide.chart;
  const wideVisual =
    slide.expression?.focus?.kind === "visual" &&
    slide.body.length <= (imageScope ? 1 : 2) &&
    slide.body.every(
      (line) =>
        !line.includes("\n") &&
        textColumns(line) <= (visualCaption.w * 72) / visualCaptionSize,
    );
  const textWidth =
    chart || (cover && image) ? 5.7 : image && !wideVisual ? 5.0 : 11.7;
  const elements: SlideElement[] = [];
  if (image) {
    elements.push({
      kind: "image",
      sourceId: image,
      box: cover
        ? { x: 6.8, y: 0.6, w: 5.75, h: 6.3 }
        : wideVisual
          ? {
              x: 0.78,
              y: 1.76,
              w: 11.7,
              h: slide.body.length || imageScope ? 4.35 : 4.95,
            }
          : { x: 6.1, y: 1.76, w: 6.45, h: 4.7 },
    });
  }
  if (chart) {
    const source = design?.materials.find((item) => item.id === chart.sourceId);
    const data =
      source?.kind === "data"
        ? readPresentationChart(chart, source.rows)
        : undefined;
    if (data)
      elements.push({
        kind: "chart",
        type: chart.type,
        data,
        box: { x: 6.66, y: 1.72, w: 5.88, h: 4.77 },
      });
  }
  if (!cover) {
    const header = design?.materials.find(
      (material) => material.kind === "image" && material.role === "header",
    );
    const footer = design?.materials.find(
      (material) => material.kind === "image" && material.role === "footer",
    );
    if (header)
      elements.push({
        kind: "image",
        sourceId: header.id,
        box: { x: 9.45, y: 0.12, w: 3.1, h: 0.42 },
      });
    if (footer)
      elements.push({
        kind: "image",
        sourceId: footer.id,
        box: { x: 9.45, y: 6.96, w: 3.1, h: 0.42 },
      });
  }
  elements.push({
    kind: "text",
    text: slide.deliveryText?.quote ?? slide.title,
    box: {
      x: 0.78,
      y: dark ? 2 : 0.66,
      w: cover ? textWidth : 11.7,
      h: dark ? 1.5 : 1.05,
    },
    fontSize: slide.deliveryText
      ? Math.min(
          26,
          Math.floor(
            ((cover ? textWidth : 11.7) * 134) /
              textColumns(slide.deliveryText.quote),
          ),
        )
      : dark
        ? 42
        : 32,
    color: dark ? "FFFFFF" : palette.ink,
    bold: true,
  });
  const media = !!image || !!chart;
  const shortRows =
    !dark &&
    slide.body.length >= 2 &&
    slide.body.length <= 4 &&
    slide.body.every(
      (line) => line.length <= (media ? 36 : 56) && !line.includes("\n"),
    );
  const color = dark ? palette.tint : palette.secondary;
  const focused = layoutEvidenceFocus(slide, design?.materials ?? [], palette);
  if (wideVisual && slide.body.length) {
    elements.push({
      kind: "text",
      text: slide.body.join("\n"),
      box: imageScope ? { ...visualCaption, y: 6.18, h: 0.37 } : visualCaption,
      fontSize: visualCaptionSize,
      color,
    });
  } else if (focused) {
    elements.push(...focused);
  } else if (shortRows) {
    const rowHeight = media ? 0.8 : 0.94;
    const rowStep = media ? 0.9 : 1.03;
    for (const [index, line] of slide.body.entries())
      elements.push({
        kind: "text",
        text: line,
        box: { x: 0.78, y: 2.08 + index * rowStep, w: textWidth, h: rowHeight },
        fontSize: media ? 19 : 26,
        color,
      });
  } else if (slide.body.length) {
    elements.push({
      kind: "text",
      text: slide.body.join("\n"),
      box: {
        x: 0.78,
        y: dark ? 3.57 : 2.05,
        w: textWidth,
        h: dark ? 2.58 : 4.32,
      },
      fontSize: media ? 19 : 22,
      color,
    });
  }
  if (imageScope)
    elements.push({
      kind: "text",
      text: scopeCaption!,
      box: followUpSource
        ? { x: 0.78, y: 6.57, w: 11.7, h: 0.43 }
        : { x: 0.78, y: 6.65, w: 11.7, h: 0.27 },
      fontSize: followUpSource ? 12 : 13,
      color: palette.secondary,
    });
  elements.push({
    kind: "text",
    text: String(page),
    box: { x: 0.78, y: 7.02, w: 0.8, h: 0.24 },
    fontSize: 10,
    color: dark ? palette.tint : palette.secondary,
  });
  return { background: dark ? palette.dark : palette.light, elements };
}

function layoutEvidenceFocus(
  slide: PresentationSlide,
  materials: PresentationDocument["materials"],
  palette: typeof palettes.engineering,
): SlideElement[] | undefined {
  const focus = slide.expression?.focus;
  if (!focus || slide.layout !== "text") return undefined;
  const text = (
    value: string,
    box: SlideBox,
    fontSize: number,
    bold = false,
  ): SlideElement => ({
    kind: "text",
    text: value,
    box,
    fontSize,
    bold,
    color: bold ? palette.ink : palette.secondary,
  });
  const heading = { y: 2.05, h: 0.97 };
  const result: SlideElement[] = [];
  if (focus.kind === "metrics") {
    const sources = new Map(materials.map((item) => [item.id, item]));
    const cells = focus.cells.map((item) => readExpressionCell(item, sources));
    if (!cells.every((item) => item !== undefined)) return undefined;
    const width = (11.7 - (cells.length - 1) * 0.44) / cells.length;
    cells.forEach((item, index) => {
      const x = 0.78 + index * (width + 0.44);
      result.push(
        text(
          item.value,
          { x, w: width, y: 2.18, h: 1.05 },
          Math.max(
            24,
            Math.min(52, Math.floor((width * 92) / item.value.length)),
          ),
          true,
        ),
      );
      result.push(text(item.label, { x, w: width, y: 3.35, h: 0.94 }, 18));
    });
    if (slide.body.length)
      result.push(
        text(slide.body.join("\n"), { x: 0.78, y: 4.6, w: 11.7, h: 2.04 }, 21),
      );
    return result;
  }
  if (focus.kind === "comparison") {
    focus.columns.forEach((column, index) => {
      const x = 0.78 + index * 6.05;
      result.push(text(column.label, { x, w: 5.65, ...heading }, 24, true));
      result.push(
        text(slide.body[column.point], { x, w: 5.65, y: 3.15, h: 3.28 }, 22),
      );
    });
    return result;
  }
  if (focus.kind === "sequence") {
    const width =
      (11.7 - (focus.points.length - 1) * 0.36) / focus.points.length;
    focus.points.forEach((point, index) => {
      const x = 0.78 + index * (width + 0.36);
      result.push(
        text(String(index + 1), { x, w: width, ...heading }, 30, true),
      );
      result.push(
        text(slide.body[point], { x, w: width, y: 3.18, h: 3.25 }, 21),
      );
    });
    return result;
  }
}

export function presentationPreflight(document: PresentationDocument) {
  return document.slides.flatMap((slide, index) => {
    const { elements } = layoutPresentationSlide(slide, index + 1, document);
    const issues: string[] = [];
    if (slide.fullPageSourceId) issues.push("核对图像中的文字和数据");
    if (slide.nativeRegions?.some(needsTextureRepair))
      issues.push("纹理文字仍在底图中，采用修复底图后可独立编辑");
    if (
      elements.some((element) => {
        if (element.kind !== "text") return false;
        const columns = (element.box.w * 72) / element.fontSize;
        const lines = element.text.split("\n").reduce((total, line) => {
          const length = textColumns(line);
          return total + Math.max(1, Math.ceil(length / columns));
        }, 0);
        return lines * element.fontSize * 1.16 > element.box.h * 72;
      })
    )
      issues.push("文字可能超出版面或缩得过小");
    if (
      slide.visualPrompt &&
      !slide.fullPageSourceId &&
      !slide.imageSourceId &&
      !slide.chart
    )
      issues.push("有待处理的配图建议");
    if (
      slide.expression?.gaps?.length ||
      [slide.title, ...slide.body, slide.notes].some(
        (text) => text && /待确认|待补充|\bTBD\b/i.test(text),
      )
    )
      issues.push("仍有待确认内容");
    return issues.length
      ? [{ page: index + 1, title: slide.title, issues }]
      : [];
  });
}
