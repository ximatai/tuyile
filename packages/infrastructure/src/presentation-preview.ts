import sharp, { type OverlayOptions } from "sharp";
import {
  layoutPresentationSlide,
  presentationChartDrawing,
  presentationSize,
  type PresentationRenderInput,
} from "@tuyile/contracts";

const xml = (text: string) =>
  text.replace(
    /[&<>]/g,
    (value) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[value]!,
  );

function splitLines(text: string, budget: number) {
  const lines: string[] = [];
  for (const source of text.split("\n")) {
    let line = "";
    let units = 0;
    for (const character of source) {
      const width = character.codePointAt(0)! > 0x2ff ? 1 : 0.59;
      if (line && units + width > budget) {
        lines.push(line);
        line = "";
        units = 0;
      }
      line += character;
      units += width;
    }
    lines.push(line);
  }
  return lines;
}

export async function renderPresentationPreview(
  input: PresentationRenderInput,
  previews: ReadonlyMap<string, Uint8Array>,
) {
  const { background, elements } = layoutPresentationSlide(
    input.slide,
    input.page,
    input,
  );
  const scale = 72;
  const width = Math.round(presentationSize.width * scale);
  const height = Math.round(presentationSize.height * scale);
  const layers: OverlayOptions[] = [];
  for (const element of elements) {
    const box = Object.fromEntries(
      Object.entries(element.box).map(([key, value]) => [
        key,
        Math.round(value * scale),
      ]),
    ) as {
      x: number;
      y: number;
      w: number;
      h: number;
    };
    if (element.kind === "chart") {
      const drawing = presentationChartDrawing(
        element.data,
        element.type,
        box.w,
        box.h,
      );
      const axis = drawing.axis;
      const marks = [
        `<line x1="${axis.x1}" x2="${axis.x2}" y1="${axis.y}" y2="${axis.y}" stroke="#637F9B"/>`,
        ...drawing.bars.map(
          (bar) =>
            `<rect x="${bar.x}" y="${bar.y}" width="${bar.width}" height="${bar.height}" fill="#${bar.color}"/>`,
        ),
        ...drawing.lines.map(
          (line) =>
            `<polyline points="${line.points.map((point) => point.join(",")).join(" ")}" fill="none" stroke="#${line.color}" stroke-width="2"/>`,
        ),
        ...drawing.labels.map(
          (item) =>
            `<text x="${item.x}" y="${item.y}" text-anchor="middle" font-size="10" fill="#1F3852">${xml(item.label)}</text>`,
        ),
      ];
      layers.push({
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${box.w}" height="${box.h}">${marks.join("")}</svg>`,
        ),
        left: box.x,
        top: box.y,
      });
      continue;
    }
    if (element.kind === "image") {
      const asset = input.materials.find(
        (item) => item.id === element.sourceId,
      );
      const bytes = asset?.kind === "image" && previews.get(asset.assetId);
      if (!bytes) throw new Error("REFERENCE_UNAVAILABLE");
      layers.push({
        input: await sharp(bytes)
          .resize(box.w, box.h, {
            fit: "contain",
            background: { r: 0, g: 0, b: 0, alpha: 0 },
          })
          .png()
          .toBuffer(),
        left: box.x,
        top: box.y,
      });
      continue;
    }
    let fontSize = element.fontSize;
    let lines = splitLines(element.text, box.w / fontSize);
    while (fontSize > 9 && lines.length * fontSize * 1.16 > box.h) {
      fontSize--;
      lines = splitLines(element.text, box.w / fontSize);
    }
    const rows = lines
      .map(
        (line, index) =>
          `<tspan x="0" y="${fontSize + Math.round(fontSize * index * 1.16)}">${xml(line)}</tspan>`,
      )
      .join("");
    layers.push({
      input: Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${box.w}" height="${box.h}"><text font-family="Noto Sans CJK SC, sans-serif" font-size="${fontSize}" font-weight="${element.bold ? 700 : 400}" fill="#${element.color}">${rows}</text></svg>`,
      ),
      left: box.x,
      top: box.y,
    });
  }
  return sharp({
    create: { width, height, channels: 3, background: `#${background}` },
  })
    .composite(layers)
    .webp({ quality: 75 })
    .toBuffer();
}
