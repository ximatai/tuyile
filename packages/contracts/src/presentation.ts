import { z } from "zod";
import {
  matchesSlideExpression,
  slideExpression,
} from "./presentation-expression.js";

export const presentationLayouts = [
  "cover",
  "section",
  "text",
  "image-right",
  "chart-right",
] as const;
const plainText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]*$/u);
export const presentationStyles = ["engineering", "warm", "forest"] as const;
export const presentationImageRoles = [
  "content",
  "cover-reference",
  "page-reference",
  "header",
  "footer",
] as const;
const imageRole = z.enum(presentationImageRoles);
const style = z.enum(presentationStyles);
const materialBase = z.object({
  id: z.uuid(),
  label: plainText(120),
  x: z.number().int().min(-100000).max(100000),
  y: z.number().int().min(-100000).max(100000),
});
const dataCell = z
  .string()
  .trim()
  .max(120)
  .regex(/^[^\u0000-\u001f]*$/u);
export const presentationTableRows = z
  .array(z.array(dataCell).min(2).max(8))
  .min(2)
  .max(41)
  .refine(
    (rows) =>
      rows.length >= 2 &&
      rows[0].every((cell) => cell.length > 0) &&
      rows.every((row) => row.length === rows[0].length),
  );
export const presentationChart = z.object({
  type: z.enum(["bar", "line"]),
  sourceId: z.uuid(),
  labelColumn: z.number().int().min(0).max(7),
  valueColumns: z
    .array(z.number().int().min(0).max(7))
    .min(1)
    .max(3)
    .refine((columns) => new Set(columns).size === columns.length),
});
export type PresentationChart = z.infer<typeof presentationChart>;
export const presentationMaterial = z.discriminatedUnion("kind", [
  materialBase.extend({ kind: z.literal("data"), rows: presentationTableRows }),
  materialBase.extend({ kind: z.literal("text"), text: plainText(12000) }),
  materialBase.extend({
    kind: z.literal("image"),
    assetId: z.uuid(),
    role: imageRole.optional(),
  }),
]);

const slideContent = z.object({
  title: plainText(100),
  layout: z.enum(presentationLayouts),
  body: z.array(plainText(240)).max(6),
  notes: plainText(2000).optional(),
  sourceIds: z.array(z.uuid()).max(16),
  imageSourceId: z.uuid().optional(),
  visualPrompt: plainText(1200).optional(),
  expression: slideExpression.optional(),
  chart: presentationChart.optional(),
});

export const presentationSlide = slideContent.extend({
  id: z.uuid(),
  x: materialBase.shape.x,
  y: materialBase.shape.y,
  locked: z.boolean().optional(),
});

export const presentationDraft = z.object({
  slides: z
    .array(slideContent.extend({ originId: z.uuid().optional() }))
    .min(1)
    .max(30),
  style: style.optional(),
  narrative: plainText(360).optional(),
});

export const presentationDocument = z
  .object({
    schemaVersion: z.literal(1),
    narrative: plainText(360).optional(),
    style: style.optional(),
    materials: z.array(presentationMaterial).max(80),
    slides: z.array(presentationSlide).max(30),
  })
  .superRefine(({ materials, slides }, ctx) => {
    const sources = new Map(
      materials.map((material) => [material.id, material]),
    );
    if (sources.size !== materials.length) {
      ctx.addIssue({
        code: "custom",
        path: ["materials"],
        message: "Duplicate material",
      });
    }
    if (
      new Set([...sources.keys(), ...slides.map((slide) => slide.id)]).size !==
      sources.size + slides.length
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["slides"],
        message: "Duplicate slide",
      });
    }
    for (const role of ["header", "footer"] as const) {
      if (
        materials.filter((item) => item.kind === "image" && item.role === role)
          .length > 1
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["materials"],
          message: `Only one ${role} image is allowed`,
        });
      }
    }
    for (const [index, slide] of slides.entries()) {
      if (!matchesSlideExpression(slide, sources))
        ctx.addIssue({
          code: "custom",
          path: ["slides", index, "expression"],
          message: "Invalid slide evidence or focus",
        });
      if (!validSlideChart(slide, sources)) {
        ctx.addIssue({
          code: "custom",
          path: ["slides", index, "chart"],
          message: "Invalid chart data reference",
        });
      }
      if (slide.sourceIds.some((sourceId) => !sources.has(sourceId))) {
        ctx.addIssue({
          code: "custom",
          path: ["slides", index, "sourceIds"],
          message: "Unknown material",
        });
      }
      if (
        (slide.layout === "image-right" && !slide.imageSourceId) ||
        (slide.imageSourceId &&
          (!["cover", "image-right"].includes(slide.layout) ||
            !slide.sourceIds.includes(slide.imageSourceId) ||
            sources.get(slide.imageSourceId)?.kind !== "image"))
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["slides", index, "imageSourceId"],
          message: "Invalid image reference for layout",
        });
      }
    }
  });

export type PresentationDocument = z.infer<typeof presentationDocument>;
export type PresentationSlide = z.infer<typeof presentationSlide>;

export const savePresentationInput = z.object({
  revision: z.number().int().min(0).max(2147483646),
  document: presentationDocument,
});
export const presentationAgentInput = z.object({
  revision: savePresentationInput.shape.revision,
  requestKey: z.uuid(),
  instruction: plainText(4000),
  materialIds: z.array(z.uuid()).max(80),
  slideId: z.uuid().optional(),
  slideIds: z
    .array(z.uuid())
    .min(2)
    .max(30)
    .refine((ids) => new Set(ids).size === ids.length)
    .optional(),
  conversationModelId: z.uuid().optional(),
  vision: z.boolean().optional(),
  reviewSlide: z.boolean().optional(),
  preserveVisual: z.boolean().optional(),
});
export type PresentationAgentInput = z.infer<typeof presentationAgentInput>;
export type PresentationDraft = z.infer<typeof presentationDraft>;

export interface PresentationSummary {
  id: string;
  name: string;
  updatedAt: string;
}
export interface PresentationSnapshot extends PresentationSummary {
  revision: number;
  document: PresentationDocument;
}
export interface PresentationJob {
  id: string;
  state: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  revision: number;
  slideId?: string;
  instruction: string;
  charged: boolean;
  errorCode: string | null;
  draft: PresentationDraft | null;
  appliedRevision: number | null;
  preserveVisual?: boolean;
  scope?: string[];
}

export const presentationPlanningContext = z.object({
  target: z.object({ id: z.uuid() }).optional(),
  retainedImageId: z.uuid().optional(),
  retainedImages: z
    .array(z.object({ slideId: z.uuid(), imageId: z.uuid() }))
    .optional(),
  scope: z.array(z.uuid()).optional(),
  allowedOrigins: z.array(z.uuid()).optional(),
  fallbackOrigins: z.boolean().optional(),
  maxSlides: z.number().int().min(1).max(30).optional(),
  materials: z.array(
    z.object({
      id: z.uuid(),
      kind: z.enum(["text", "image", "data"]),
      rows: presentationTableRows.optional(),
      text: plainText(12000).optional(),
      role: imageRole.optional(),
    }),
  ),
});

export function draftMatchesPresentationSources(
  draft: PresentationDraft,
  context: z.infer<typeof presentationPlanningContext>,
) {
  if (context.target && draft.slides.length !== 1) return false;
  const sources = new Map(context.materials.map((item) => [item.id, item]));
  const origins = draft.slides.flatMap((slide) =>
    slide.originId ? [slide.originId] : [],
  );
  const allowedOrigins = context.allowedOrigins ?? context.scope;
  if (
    draft.slides.length > (context.maxSlides ?? 30) ||
    new Set(origins).size !== origins.length ||
    (allowedOrigins && origins.some((id) => !allowedOrigins.includes(id)))
  )
    return false;
  const reserved = new Set(origins);
  const retained = new Map(
    context.retainedImages?.map((image) => [image.slideId, image.imageId]),
  );
  return draft.slides.every((slide, index) => {
    const fallback = context.fallbackOrigins
      ? context.scope?.[index]
      : undefined;
    const page =
      slide.originId ??
      (fallback && !reserved.has(fallback) ? fallback : undefined);
    const image =
      context.retainedImageId ?? (page ? retained.get(page) : undefined);
    return (
      (!image ||
        (!slide.chart &&
          (!slide.expression?.focus ||
            (slide.expression.focus.kind === "visual" &&
              slide.imageSourceId === image)) &&
          new Set([
            ...slide.sourceIds.filter(
              (id) =>
                id !== slide.imageSourceId ||
                slide.expression?.evidence.some((item) => item.sourceId === id),
            ),
            image,
          ]).size <= 16)) &&
      validSlideChart(slide, sources) &&
      matchesSlideExpression(slide, sources) &&
      slide.sourceIds.every((source) => sources.has(source)) &&
      (slide.layout !== "image-right" || !!slide.imageSourceId) &&
      (!slide.imageSourceId ||
        (["cover", "image-right"].includes(slide.layout) &&
          slide.sourceIds.includes(slide.imageSourceId) &&
          sources.get(slide.imageSourceId)?.kind === "image" &&
          (!sources.get(slide.imageSourceId)?.role ||
            sources.get(slide.imageSourceId)?.role === "content")))
    );
  });
}

export const presentationRenderInput = z.object({
  slide: presentationSlide,
  page: z.number().int().min(1).max(30),
  style: style.optional(),
  materials: z.array(presentationMaterial).max(6),
});
export type PresentationRenderInput = z.infer<typeof presentationRenderInput>;

export type PresentationRenderIssue = {
  code: "text-clipped" | "text-shrunk";
  excerpt: string;
};
export const presentationRenderIssueLabels: Record<
  PresentationRenderIssue["code"],
  string
> = {
  "text-clipped": "文字超出渲染框",
  "text-shrunk": "文字在渲染中明显缩小",
};
export type PresentationRenderReport = {
  revision: number;
  pages: ({
    slideId: string;
    page: number;
    title: string;
  } & (
    | { status: "rendered"; issues: PresentationRenderIssue[] }
    | { status: "unavailable" }
  ))[];
};

export function presentationPageRenderInput(
  document: PresentationDocument,
  slide: PresentationSlide,
  page: number,
): PresentationRenderInput {
  const focus = slide.expression?.focus;
  const data = new Set(
    focus?.kind === "metrics" ? focus.cells.map((cell) => cell.sourceId) : [],
  );
  return {
    slide,
    page,
    style: document.style,
    materials: document.materials.filter((item) =>
      item.kind === "data"
        ? data.has(item.id) || slide.chart?.sourceId === item.id
        : item.kind === "image" &&
          (slide.imageSourceId === item.id ||
            (slide.layout !== "cover" &&
              (item.role === "header" || item.role === "footer"))),
    ),
  };
}

export function hasProtectedPresentationVisual(slide: PresentationSlide) {
  return (
    (slide.expression?.focus && slide.expression.focus.kind !== "visual") ||
    !!slide.expression?.evidence.some(
      (item) => item.kind === "image" && item.sourceId === slide.imageSourceId,
    )
  );
}

export function retainSlideImage<T extends PresentationDraft["slides"][number]>(
  proposal: T,
  original: PresentationSlide,
): T {
  if (!original.imageSourceId) return proposal;
  return {
    ...proposal,
    imageSourceId: original.imageSourceId,
    layout: original.layout,
    ...(proposal.expression?.focus &&
    (proposal.expression.focus.kind !== "visual" ||
      original.layout !== "image-right")
      ? { expression: { ...proposal.expression, focus: undefined } }
      : {}),
    sourceIds: [
      ...new Set([
        ...proposal.sourceIds.filter(
          (id) =>
            id !== proposal.imageSourceId ||
            proposal.expression?.evidence.some((item) => item.sourceId === id),
        ),
        original.imageSourceId,
      ]),
    ],
  };
}

type ChartSlide = Pick<PresentationSlide, "chart" | "layout" | "sourceIds">;

function validSlideChart(
  slide: ChartSlide,
  sources: ReadonlyMap<string, { kind: string; rows?: string[][] }>,
) {
  if (!slide.chart) return slide.layout !== "chart-right";
  const source = sources.get(slide.chart.sourceId);
  return (
    slide.layout === "chart-right" &&
    slide.sourceIds.includes(slide.chart.sourceId) &&
    source?.kind === "data" &&
    !!source.rows &&
    !!readPresentationChart(slide.chart, source.rows)
  );
}

export function readPresentationChart(
  chart: PresentationChart,
  rows: string[][],
) {
  const [header, ...body] = rows;
  if (
    !header ||
    chart.valueColumns.includes(chart.labelColumn) ||
    chart.valueColumns.some((column) => !header[column])
  )
    return undefined;
  const labels = body.map((row) => row[chart.labelColumn]);
  if (!labels.length || labels.some((label) => !label)) return undefined;
  const series = chart.valueColumns.map((column) => ({
    name: header[column],
    values: body.map((row) => {
      const value = row[column];
      if (
        !value ||
        !/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)
      )
        return NaN;
      return Number(value);
    }),
  }));
  if (
    series.some((entry) =>
      entry.values.some(
        (value) => !Number.isFinite(value) || Math.abs(value) > 1e15,
      ),
    )
  )
    return undefined;
  return { labels, series };
}

export interface PresentationVersionSummary {
  revision: number;
  createdAt: string;
}

export function parsePresentationTable(text: string) {
  const normalized = text.trim().replace(/^\ufeff/, "");
  if (!normalized || normalized.length > 40000) return undefined;
  const lines = normalized.split(/\r\n|\n|\r/);
  const tabular = lines[0].includes("\t");
  const rows: string[][] = [];
  for (const line of lines) {
    if (tabular) {
      rows.push(line.split("\t"));
      continue;
    }
    const cells: string[] = [];
    const pattern = /(?:^|,)(?:"((?:""|[^"])*)"|([^",]*))/g;
    let consumed = 0;
    for (const field of line.matchAll(pattern)) {
      if (field.index !== consumed) return undefined;
      consumed += field[0].length;
      cells.push(
        field[1] === undefined ? field[2] : field[1].replace(/""/g, '"'),
      );
    }
    if (consumed !== line.length) return undefined;
    rows.push(cells);
  }
  const parsed = presentationTableRows.safeParse(rows);
  return parsed.success ? parsed.data : undefined;
}
