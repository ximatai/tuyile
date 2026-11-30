import sharp, { type OverlayOptions } from "sharp";
import {
  layoutPresentationSlide,
  presentationChartDrawing,
  presentationSize,
  type PresentationRenderInput,
  type PresentationRenderIssue,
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
      const width =
        character.codePointAt(0)! > 0x2ff
          ? 1
          : /[MW@%&]/.test(character)
            ? 1.05
            : /[A-Z]/.test(character)
              ? 0.78
              : 0.62;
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
  return (await inspectPresentationPreview(input, previews)).bytes;
}

export async function inspectPresentationPreview(
  input: PresentationRenderInput,
  previews: ReadonlyMap<string, Uint8Array>,
  output: "preview" | "png" = "preview",
) {
  const issues: PresentationRenderIssue[] = [];
  const { background, elements } = layoutPresentationSlide(
    input.slide,
    input.page,
    input,
  );
  const density = output === "png" ? 2 : 1;
  const scale = 72 * density;
  const width = Math.round(presentationSize.width * scale);
  const height = Math.round(presentationSize.height * scale);
  const layers: OverlayOptions[] = [];
  for (const element of elements) {
    const x = Math.round(element.box.x * scale);
    const y = Math.round(element.box.y * scale);
    const box = {
      x,
      y,
      w: Math.round((element.box.x + element.box.w) * scale) - x,
      h: Math.round((element.box.y + element.box.h) * scale) - y,
    };
    if (element.kind === "fill") {
      layers.push({
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${box.w}" height="${box.h}"><rect width="100%" height="100%" fill="#${element.color}"/></svg>`,
        ),
        left: box.x,
        top: box.y,
      });
      continue;
    }
    if (element.kind === "chart") {
      const drawing = presentationChartDrawing(
        element.data,
        element.type,
        box.w / density,
        box.h / density,
        element.appearance,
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
            `<polyline points="${line.points.map((point) => point.join(",")).join(" ")}" fill="none" stroke="#${line.color}" stroke-width="${drawing.lineWidth}"/>`,
        ),
        ...drawing.legend.map(
          (item) =>
            `<rect x="${item.x}" y="${item.y - 7}" width="7" height="7" fill="#${item.color}"/><text x="${item.x + 10}" y="${item.y}" font-size="9" textLength="${item.textWidth}" lengthAdjust="spacingAndGlyphs">${xml(item.name)}</text>`,
        ),
        ...drawing.ticks.map(
          (item) =>
            `<text x="${item.x}" y="${item.y}" text-anchor="end" dominant-baseline="middle" font-size="9" fill="#1F3852">${xml(item.label)}</text>`,
        ),
        ...[...drawing.labels, ...drawing.pointLabels].map(
          (item) =>
            `<text x="${item.x}" y="${item.y}" text-anchor="middle" font-size="10" fill="#1F3852">${xml(item.label)}</text>`,
        ),
      ];
      layers.push({
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${box.w}" height="${box.h}" viewBox="0 0 ${box.w / density} ${box.h / density}">${marks.join("")}</svg>`,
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
    let fontSize = element.fontSize * density;
    let lines = splitLines(element.text, box.w / fontSize);
    while (fontSize > 9 * density && lines.length * fontSize * 1.16 > box.h) {
      fontSize--;
      lines = splitLines(element.text, box.w / fontSize);
    }
    const paintedHeight =
      fontSize +
      Math.round(fontSize * (lines.length - 1) * 1.16) +
      Math.ceil(fontSize * 0.15);
    const excerpt = [...element.text.trim()].slice(0, 48).join("");
    if (paintedHeight > box.h) issues.push({ code: "text-clipped", excerpt });
    else if (fontSize < element.fontSize * density * 0.85)
      issues.push({ code: "text-shrunk", excerpt });
    const anchor =
      element.align === "center"
        ? "middle"
        : element.align === "right"
          ? "end"
          : "start";
    const textX =
      anchor === "middle" ? box.w / 2 : anchor === "end" ? box.w : 0;
    const rows = lines
      .map(
        (line, index) =>
          `<tspan x="${textX}" y="${fontSize + Math.round(fontSize * index * 1.16)}">${xml(line)}</tspan>`,
      )
      .join("");
    layers.push({
      input: Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${box.w}" height="${box.h}"><text font-family="Noto Sans CJK SC, sans-serif" font-size="${fontSize}" text-anchor="${anchor}" font-weight="${element.bold ? 700 : 400}" fill="#${element.color}">${rows}</text></svg>`,
      ),
      left: box.x,
      top: box.y,
    });
  }
  const canvas = sharp({
    create: { width, height, channels: 3, background: `#${background}` },
  }).composite(layers);
  const bytes = await (
    output === "png" ? canvas.png() : canvas.webp({ quality: 75 })
  ).toBuffer();
  return { bytes, issues };
}
