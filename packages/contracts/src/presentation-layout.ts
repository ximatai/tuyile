import { readPresentationChart } from "./presentation.js";
import type {
  PresentationDocument,
  PresentationSlide,
} from "./presentation.js";

export const presentationSize = { width: 13.333333, height: 7.5 };
export type SlideBox = { x: number; y: number; w: number; h: number };
export type SlideElement =
  | { kind: "image"; sourceId: string; box: SlideBox }
  | {
      kind: "chart";
      type: "bar" | "line";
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
    };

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

export function layoutPresentationSlide(
  slide: PresentationSlide,
  page: number,
  design?: Pick<PresentationDocument, "style" | "materials">,
) {
  const palette = palettes[design?.style ?? "engineering"];
  const cover = slide.layout === "cover";
  const section = slide.layout === "section";
  const dark = cover || section;
  const image = slide.imageSourceId;
  const chart = slide.chart;
  const textWidth = image || chart ? 5.7 : 11.7;
  const elements: SlideElement[] = [];
  if (image) {
    elements.push({
      kind: "image",
      sourceId: image,
      box: { x: 6.8, y: cover ? 0.6 : 1.55, w: 5.75, h: cover ? 6.3 : 4.9 },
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
    text: slide.title,
    box: { x: 0.78, y: dark ? 2 : 0.66, w: textWidth, h: dark ? 1.5 : 1.24 },
    fontSize: dark ? 42 : 31,
    color: dark ? "FFFFFF" : palette.ink,
    bold: true,
  });
  if (slide.body.length) {
    elements.push({
      kind: "text",
      text: slide.body.join("\n"),
      box: {
        x: 0.78,
        y: dark ? 3.65 : 2.2,
        w: textWidth,
        h: dark ? 2.58 : 4.22,
      },
      fontSize: image || chart ? 18 : 22,
      color: dark ? palette.tint : palette.secondary,
    });
  }
  elements.push({
    kind: "text",
    text: String(page),
    box: { x: 0.78, y: 7.02, w: 0.8, h: 0.24 },
    fontSize: 10,
    color: dark ? palette.tint : palette.secondary,
  });
  return { background: dark ? palette.dark : palette.light, elements };
}

export function presentationPreflight(document: PresentationDocument) {
  return document.slides.flatMap((slide, index) => {
    const { elements } = layoutPresentationSlide(slide, index + 1, document);
    const issues: string[] = [];
    if (
      elements.some((element) => {
        if (element.kind !== "text") return false;
        const columns = (element.box.w * 72) / element.fontSize;
        const lines = element.text.split("\n").reduce((total, line) => {
          const length = [...line].reduce(
            (count, character) =>
              count + (character.codePointAt(0)! > 0x2ff ? 1 : 0.59),
            0,
          );
          return total + Math.max(1, Math.ceil(length / columns));
        }, 0);
        return lines * element.fontSize * 1.16 > element.box.h * 72;
      })
    )
      issues.push("文字可能超出版面或缩得过小");
    if (slide.visualPrompt && !slide.imageSourceId && !slide.chart)
      issues.push("有待处理的配图建议");
    if (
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
