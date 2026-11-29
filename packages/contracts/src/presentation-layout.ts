import type { PresentationSlide } from "./presentation.js";

export const presentationSize = { width: 13.333333, height: 7.5 };
export type SlideBox = { x: number; y: number; w: number; h: number };
export type SlideElement =
  | { kind: "image"; sourceId: string; box: SlideBox }
  | {
      kind: "text";
      text: string;
      box: SlideBox;
      fontSize: number;
      color: string;
      bold?: boolean;
    };

export function layoutPresentationSlide(
  slide: PresentationSlide,
  page: number,
) {
  const cover = slide.layout === "cover";
  const section = slide.layout === "section";
  const dark = cover || section;
  const image = slide.imageSourceId;
  const textWidth = image ? 5.7 : 11.7;
  const elements: SlideElement[] = [];
  if (image) {
    elements.push({
      kind: "image",
      sourceId: image,
      box: { x: 6.8, y: cover ? 0.6 : 1.55, w: 5.75, h: cover ? 6.3 : 4.9 },
    });
  }
  elements.push({
    kind: "text",
    text: slide.title,
    box: { x: 0.78, y: dark ? 2 : 0.66, w: textWidth, h: dark ? 1.5 : 1.24 },
    fontSize: dark ? 42 : 31,
    color: dark ? "FFFFFF" : "122949",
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
      fontSize: image ? 18 : 22,
      color: dark ? "E1EEFF" : "273D56",
    });
  }
  elements.push({
    kind: "text",
    text: String(page),
    box: { x: 0.78, y: 7.02, w: 0.8, h: 0.24 },
    fontSize: 10,
    color: dark ? "E1EEFF" : "273D56",
  });
  return { background: dark ? "112D50" : "FFFFFF", elements };
}
