import { z } from "zod";
import {
  mainImageEvidence,
  matchesSlideExpression,
  slideExpression,
  slideExpressionProblem,
  type SlideExpression,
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
const imageRole = z.enum([...presentationImageRoles, "page-draft"]);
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

const regionCoordinate = z.number().min(0).max(100);
const regionBox = z
  .object({
    x: regionCoordinate,
    y: regionCoordinate,
    w: z.number().min(4).max(100),
    h: z.number().min(4).max(100),
  })
  .refine(({ x, y, w, h }) => x + w <= 100 && y + h <= 100);
const regionColor = z.string().regex(/^[0-9A-Fa-f]{6}$/);
const regionBase = {
  box: regionBox,
  background: regionColor,
  cleanBackground: z.literal(true).optional(),
  sourceBox: regionBox.optional(),
  sourceBackground: regionColor.optional(),
  editIndex: z.number().int().min(0).max(3).optional(),
};
const presentationChartAppearance = z.object({
  axis: z
    .object({
      min: z.number().min(-1e15).max(1e15),
      max: z.number().min(-1e15).max(1e15),
      step: z.number().positive().max(1e15).optional(),
    })
    .refine(
      ({ min, max, step }) => min < max && (!step || (max - min) / step <= 12),
    )
    .optional(),
  unit: z.literal("percent-points").optional(),
  decimals: z.number().int().min(0).max(3).optional(),
  pointLabels: z.boolean().optional(),
  seriesColor: regionColor.optional(),
  lineWidth: z.number().min(1).max(6).optional(),
});
export type PresentationChartAppearance = z.infer<
  typeof presentationChartAppearance
>;
const numericToken =
  /^-?(?:\d{1,15}|\d{1,3}(?:,\d{3}){1,4})(?:\.\d{1,6})?(?:[ \t]*%)?$/u;
const normalizeNumericText = (text: string) =>
  text.normalize("NFKC").replace(/−/gu, "-");

export const presentationNativeRegion = z.discriminatedUnion("kind", [
  z.object({
    ...regionBase,
    kind: z.literal("text"),
    texturedBackground: z.literal(true).optional(),
    text: plainText(240),
    color: regionColor,
    fontSize: z.number().int().min(10).max(90),
    align: z.enum(["left", "center", "right"]).optional(),
    bold: z.boolean().optional(),
    sourceValue: z
      .string()
      .max(36)
      .transform(normalizeNumericText)
      .pipe(z.string().regex(numericToken))
      .optional(),
  }),
  z.object({
    ...regionBase,
    kind: z.literal("chart"),
    chart: presentationChart,
    appearance: presentationChartAppearance.optional(),
  }),
]);
export type PresentationNativeRegion = z.infer<typeof presentationNativeRegion>;

export function needsTextureRepair(region: PresentationNativeRegion) {
  return (
    region.kind === "text" &&
    !!region.texturedBackground &&
    !region.cleanBackground
  );
}

export const deliveryMetricsBox = { x: 0, y: 26, w: 100, h: 32 };
export const deliveryHeadingBox = { x: 0, y: 0, w: 100, h: 15 };
export const deliveryEvidenceBox = { x: 53, y: 19, w: 44, h: 67 };
const deliveryText = z.object({
  sourceId: z.uuid(),
  quote: plainText(85).refine((value) => !/[\r\n]/u.test(value)),
});
export function hasDeliveryEvidence(slide: {
  imageSourceId?: string;
  layout?: string;
  expression?: SlideExpression;
}) {
  return (
    slide.layout === "image-right" &&
    !!slide.imageSourceId &&
    !!slide.expression?.evidence.some(
      (item) => item.kind === "image" && item.sourceId === slide.imageSourceId,
    )
  );
}
export function usesOriginalProjection(slide: PresentationSlide) {
  return (
    !!slide.projectOriginal &&
    !slide.fullPageSourceId &&
    !slide.chart &&
    hasDeliveryEvidence(slide)
  );
}
export function protectedVisualBoxes(slide: {
  imageSourceId?: string;
  layout?: string;
  expression?: SlideExpression;
  deliveryText?: z.infer<typeof deliveryText>;
  protectedVisual?: true;
  nativeMetrics?: true;
}) {
  if (!slide.protectedVisual) return [];
  return [
    ...(slide.deliveryText ? [deliveryHeadingBox] : []),
    ...(slide.nativeMetrics ? [deliveryMetricsBox] : []),
    ...(hasDeliveryEvidence(slide) ? [deliveryEvidenceBox] : []),
  ];
}

const slideContent = z.object({
  title: plainText(100),
  layout: z.enum(presentationLayouts),
  body: z.array(plainText(240)).max(6),
  notes: plainText(2000).optional(),
  sourceIds: z.array(z.uuid()).max(16),
  imageSourceId: z.uuid().optional(),
  visualPrompt: plainText(1200).optional(),
  projectOriginal: z.literal(true).optional(),
  deliveryText: deliveryText.optional(),
  expression: slideExpression.optional(),
  chart: presentationChart.optional(),
  nativeRegions: z.array(presentationNativeRegion).min(1).max(4).optional(),
});

export const presentationSlide = slideContent.extend({
  id: z.uuid(),
  x: materialBase.shape.x,
  y: materialBase.shape.y,
  fullPageSourceId: z.uuid().optional(),
  protectedVisual: z.literal(true).optional(),
  nativeMetrics: z.literal(true).optional(),
  locked: z.boolean().optional(),
});

export const presentationDraft = z.object({
  slides: z
    .array(slideContent.extend({ originId: z.uuid().optional() }))
    .min(1)
    .max(30),
  style: style.optional(),
  narrative: plainText(360).optional(),
  visualFindings: z.array(plainText(240)).max(12).optional(),
});

export const presentationDocument = z
  .object({
    schemaVersion: z.literal(1),
    narrative: plainText(360).optional(),
    style: style.optional(),
    materials: z.array(presentationMaterial).max(80),
    slides: z.array(presentationSlide).max(30),
    canvasPages: z.array(presentationSlide).max(30).optional(),
  })
  .superRefine(({ materials, slides: ordered, canvasPages }, ctx) => {
    const slides = [...ordered, ...(canvasPages ?? [])];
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
      const fullPage = slide.fullPageSourceId
        ? sources.get(slide.fullPageSourceId)
        : undefined;
      if (
        slide.fullPageSourceId &&
        (fullPage?.kind !== "image" || fullPage.role !== "page-draft")
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["slides", index, "fullPageSourceId"],
          message: "Invalid full-page visual reference",
        });
      }
      if (
        slide.nativeRegions &&
        (!fullPage ||
          slide.nativeRegions.some((r) => r.editIndex !== undefined) ||
          !validNativeRegions(slide, sources))
      )
        ctx.addIssue({
          code: "custom",
          path: ["slides", index, "nativeRegions"],
          message: "Invalid editable region on full-page visual",
        });
      if (!matchesDeliveryText(slide, sources))
        ctx.addIssue({
          code: "custom",
          path: ["slides", index, "deliveryText"],
          message: "Delivery text must quote a linked text source verbatim",
        });
      if (
        slide.nativeMetrics &&
        (!slide.protectedVisual || slide.expression?.focus?.kind !== "metrics")
      )
        ctx.addIssue({
          code: "custom",
          path: ["slides", index, "nativeMetrics"],
          message: "Expected protected table metrics",
        });
      if (slide.protectedVisual && !fullPage)
        ctx.addIssue({
          code: "custom",
          path: ["slides", index, "protectedVisual"],
          message: "Expected an adopted page image",
        });
      if (
        slide.nativeRegions?.some((region) =>
          protectedVisualBoxes(slide).some((box) =>
            regionsOverlap(box, region.box),
          ),
        )
      )
        ctx.addIssue({
          code: "custom",
          path: ["slides", index, "nativeRegions"],
          message: "Region overlaps protected slide content",
        });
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
  canvasOnly: z.literal(true).optional(),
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
  selection: regionBox.optional(),
  rebuildVisual: z.enum(["page", "regions", "check", "proof"]).optional(),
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
  currentProof?: boolean;
  canvasOnly?: true;
  id: string;
  state: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  revision: number;
  slideId?: string;
  instruction: string;
  charged: boolean;
  errorCode: string | null;
  draft: PresentationDraft | null;
  appliedRevision: number | null;
  materialIds?: string[];
  preserveVisual?: boolean;
  rebuildVisual?: PresentationAgentInput["rebuildVisual"];
  scope?: string[];
}

export const presentationPlanningContext = z.object({
  target: z
    .object({
      id: z.uuid(),
      protectedBoxes: z.array(regionBox).optional(),
      sourceIds: z.array(z.uuid()).optional(),
      nativeRegions: z.array(presentationNativeRegion).optional(),
    })
    .optional(),
  selection: regionBox.optional(),
  rebuildVisual: z.enum(["page", "regions", "check", "proof"]).optional(),
  retainedDeliverySources: z
    .array(z.object({ slideId: z.uuid(), sourceId: z.uuid() }))
    .optional(),
  retainedImageId: z.uuid().optional(),
  retainedImages: z
    .array(
      z.object({
        slideId: z.uuid(),
        imageId: z.uuid(),
        projected: z.boolean().optional(),
        followUpSourceId: z.uuid().optional(),
      }),
    )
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
  return presentationDraftProblems(draft, context).length === 0;
}

export function presentationDraftProblems(
  draft: PresentationDraft,
  context: z.infer<typeof presentationPlanningContext>,
) {
  const problems: string[] = [];
  if (context.rebuildVisual === "proof") {
    const regions = draft.slides[0]?.nativeRegions;
    if (!draft.visualFindings || (regions && !draft.visualFindings.length))
      problems.push(
        "visualFindings · 必须写明具体问题，正常页返回空数组且不提供图层。",
      );
    if (
      regions?.some(
        (r) =>
          r.cleanBackground ||
          r.sourceBox ||
          (r.kind === "text" && r.texturedBackground),
      )
    )
      problems.push(
        "nativeRegions · 仅在平整背景作局部覆盖，纹理或需擦除原图的问题只报告。",
      );
    problems.push(
      ...presentationDraftProblems(draft, {
        ...context,
        rebuildVisual: regions ? "regions" : "check",
      }),
    );
    return problems;
  }
  if (context.rebuildVisual === "check" && !draft.visualFindings)
    problems.push(
      "visualFindings · 返回数组，列出画面和依据之间的问题；没有发现时返回空数组。",
    );
  if (context.target && draft.slides.length !== 1)
    problems.push("slides · 单页修订应恰好返回一页。");
  const sources = new Map(context.materials.map((item) => [item.id, item]));
  const origins = draft.slides.flatMap((slide) =>
    slide.originId ? [slide.originId] : [],
  );
  const allowedOrigins = context.allowedOrigins ?? context.scope;
  if (draft.slides.length > (context.maxSlides ?? 30))
    problems.push(`slides · 最多返回 ${context.maxSlides ?? 30} 页。`);
  if (
    new Set(origins).size !== origins.length ||
    (allowedOrigins && origins.some((id) => !allowedOrigins.includes(id)))
  )
    problems.push("slides.originId · 必须来自 allowedOrigins，且不能重复。");
  const reserved = new Set(origins);
  const retained = new Map(
    context.retainedImages?.map((image) => [image.slideId, image]),
  );
  const retainedDelivery = new Map(
    context.retainedDeliverySources?.map((item) => [
      item.slideId,
      item.sourceId,
    ]),
  );
  for (const [index, slide] of draft.slides.entries()) {
    const location = `slides.${index}`;
    const fallback = context.fallbackOrigins
      ? context.scope?.[index]
      : undefined;
    const page =
      slide.originId ??
      (fallback && !reserved.has(fallback) ? fallback : undefined);
    const binding = page ? retained.get(page) : undefined;
    const image = context.retainedImageId ?? binding?.imageId;
    const deliverySource = page && retainedDelivery.get(page);
    if (
      image &&
      (slide.chart ||
        (slide.expression?.focus &&
          (slide.expression.focus.kind !== "visual" ||
            slide.imageSourceId !== image)))
    )
      problems.push(
        `${location} · 此页保留原图，不能改为图表，visual 焦点须使用保留原图。`,
      );
    if (context.rebuildVisual !== "regions" && (image || deliverySource)) {
      const adoptedSources = new Set(
        slide.sourceIds.filter(
          (id) =>
            !image ||
            id !== slide.imageSourceId ||
            slide.expression?.evidence.some((item) => item.sourceId === id),
        ),
      );
      if (image) adoptedSources.add(image);
      if (binding?.projected) {
        if (binding.followUpSourceId)
          adoptedSources.add(binding.followUpSourceId);
        const otherEvidence = slide.expression?.evidence.filter(
          (item) => item.kind !== "image" || item.sourceId !== image,
        );
        if ((otherEvidence?.length ?? 0) + 1 > 8)
          problems.push(
            `${location}.expression.evidence · 计入保留的截图证据后最多 8 项，请减少其他证据。`,
          );
      }
      if (deliverySource) adoptedSources.add(deliverySource);
      else if (slide.deliveryText)
        adoptedSources.add(slide.deliveryText.sourceId);
      if (adoptedSources.size > 16)
        problems.push(
          `${location}.sourceIds · 计入保留的原图、后续说明和送审核定文案后最多 16 个来源，请减少其他引用。`,
        );
    }
    if (
      context.rebuildVisual === "regions"
        ? !slide.nativeRegions || !validNativeRegions(slide, sources)
        : !!slide.nativeRegions
    )
      problems.push(
        `${location}.nativeRegions · 仅局部可编辑化使用。区域应可容纳独立原生文本或已引用的原表图表且不可重叠。`,
      );
    if (context.rebuildVisual === "regions" && slide.nativeRegions) {
      for (const [index, region] of slide.nativeRegions.entries()) {
        const replaced = context.target?.nativeRegions?.filter((old, i) =>
          region.editIndex === undefined
            ? regionsOverlap(region.box, old.box)
            : region.editIndex === i,
        );
        const selectedBox = context.selection;
        if (
          selectedBox &&
          (!selectionMatchesBox(selectedBox, region.box) ||
            replaced?.some((old) => !selectionMatchesBox(selectedBox, old.box)))
        )
          problems.push(
            `${location}.nativeRegions.${index}.box · 返回用户圈选位置的对象。`,
          );

        if (
          region.kind === "chart" &&
          region.appearance?.pointLabels === undefined
        )
          problems.push(
            `${location}.nativeRegions.${index}.appearance · 图表需要写明 pointLabels（可见点位数字则为 true，否则为 false）。同时填写能确认的纵轴、单位、精度和系列样式。`,
          );
      }
      const merged = mergePresentationRegions(
        context.target?.nativeRegions,
        slide.nativeRegions,
      );
      if (!merged)
        problems.push(
          `${location}.nativeRegions · 待修复纹理图层须先修复底图。新区域须完整覆盖被替换的旧对象，合并后最多 4 个区域。`,
        );
      const sourceIds = new Set([
        ...(context.target?.sourceIds ?? []),
        ...slide.nativeRegions.flatMap((region) =>
          region.kind === "chart" ? [region.chart.sourceId] : [],
        ),
      ]);
      if (sourceIds.size > 16)
        problems.push(
          `${location}.sourceIds · 合并后最多 16 个来源。使用该页已有原表或减少新增区域。`,
        );
    }

    if (!matchesDeliveryText(slide, sources))
      problems.push(
        `${location}.deliveryText · 须逐字摘录 sourceIds 中的一项文字材料。`,
      );
    if (
      context.target?.protectedBoxes?.some((box) =>
        slide.nativeRegions?.some((region) => regionsOverlap(box, region.box)),
      )
    )
      problems.push(
        `${location}.nativeRegions · 调整区域，避开受保护的证据图与核定文案。`,
      );

    if (!validSlideChart(slide, sources))
      problems.push(
        `${location}.chart · 图表须选用授权表格中的有效数值列并列入 sourceIds。`,
      );
    const expressionProblem = slideExpressionProblem(slide, sources, true);
    if (expressionProblem)
      problems.push(`${location}.expression.${expressionProblem}`);
    if (slide.sourceIds.some((source) => !sources.has(source)))
      problems.push(`${location}.sourceIds · 只能引用 materials 中的素材 ID。`);
    if (
      (slide.layout === "image-right" && !slide.imageSourceId) ||
      (slide.imageSourceId &&
        (!["cover", "image-right"].includes(slide.layout) ||
          !slide.sourceIds.includes(slide.imageSourceId) ||
          sources.get(slide.imageSourceId)?.kind !== "image" ||
          (sources.get(slide.imageSourceId)?.role &&
            sources.get(slide.imageSourceId)?.role !== "content")))
    )
      problems.push(
        `${location}.imageSourceId · 图片只用于 cover 或 image-right，使用 sourceIds 中的内容图。image-right 必须有图。`,
      );
  }
  return problems;
}

export const presentationRenderInput = z.object({
  slide: presentationSlide,
  page: z.number().int().min(1).max(30),
  style: style.optional(),
  materials: z.array(presentationMaterial).max(8),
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
  const followUp = mainImageEvidence(slide)?.followUpSourceId;
  return {
    slide,
    page,
    style: document.style,
    materials: document.materials.filter((item) => {
      if (slide.fullPageSourceId)
        return (
          item.id === slide.fullPageSourceId ||
          (slide.nativeMetrics && data.has(item.id)) ||
          (slide.protectedVisual &&
            hasDeliveryEvidence(slide) &&
            (item.id === slide.imageSourceId || item.id === followUp)) ||
          (item.kind === "data" &&
            slide.nativeRegions?.some(
              (region) =>
                region.kind === "chart" && region.chart.sourceId === item.id,
            ))
        );
      if (usesOriginalProjection(slide))
        return item.id === slide.imageSourceId || item.id === followUp;
      if (item.kind === "text") return item.id === followUp;
      if (item.kind === "data")
        return data.has(item.id) || slide.chart?.sourceId === item.id;
      return (
        slide.imageSourceId === item.id ||
        (slide.layout !== "cover" &&
          (item.role === "header" || item.role === "footer"))
      );
    }),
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

export function projectedImageEvidence(slide: PresentationSlide) {
  if (!usesOriginalProjection(slide)) return;
  return (
    mainImageEvidence(slide) ??
    slide.expression?.evidence.find(
      (item): item is Extract<typeof item, { kind: "image" }> =>
        item.kind === "image" && item.sourceId === slide.imageSourceId,
    )
  );
}

export function retainSlideImage<T extends PresentationDraft["slides"][number]>(
  proposal: T,
  original: PresentationSlide,
): T {
  if (!original.imageSourceId) return proposal;
  const retained = projectedImageEvidence(original);
  const expression = retained
    ? {
        purpose: original.expression!.purpose,
        ...proposal.expression,
        evidence: [
          retained,
          ...(proposal.expression?.evidence ?? []).filter(
            (item) =>
              item.kind !== "image" || item.sourceId !== original.imageSourceId,
          ),
        ],
      }
    : proposal.expression;
  return {
    ...proposal,
    imageSourceId: original.imageSourceId,
    layout: original.layout,
    ...(original.projectOriginal && { projectOriginal: true }),
    expression:
      expression?.focus &&
      (expression.focus.kind !== "visual" || original.layout !== "image-right")
        ? { ...expression, focus: undefined }
        : expression,
    sourceIds: [
      ...new Set([
        ...proposal.sourceIds.filter(
          (id) =>
            id !== proposal.imageSourceId ||
            proposal.expression?.evidence.some((item) => item.sourceId === id),
        ),
        original.imageSourceId,
        ...(retained && retained.kind === "image" && retained.followUpSourceId
          ? [retained.followUpSourceId]
          : []),
      ]),
    ],
  };
}

function matchesDeliveryText(
  slide: { deliveryText?: z.infer<typeof deliveryText>; sourceIds: string[] },
  sources: ReadonlyMap<string, { kind: string; text?: string }>,
) {
  const quote = slide.deliveryText;
  if (!quote) return true;
  const source = sources.get(quote.sourceId);
  return (
    slide.sourceIds.includes(quote.sourceId) &&
    source?.kind === "text" &&
    !!source.text?.includes(quote.quote)
  );
}

export function repeatedPresentationValues(
  slide: Pick<
    PresentationSlide,
    "title" | "body" | "deliveryText" | "nativeRegions"
  >,
  regions: readonly PresentationNativeRegion[],
) {
  const valuesIn = (text: string): string[] => {
    const matches = normalizeNumericText(text).match(
      /(?<![\d.])-?(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?(?:[ \t]*%)?(?![\d.])/gu,
    );
    return (matches ?? []).map((value) => value.replace(/[, \t]/gu, ""));
  };
  const values = new Set(
    regions.flatMap((region) =>
      region.kind === "text" ? valuesIn(region.sourceValue ?? region.text) : [],
    ),
  );
  const entries = [
    { label: "标题", text: slide.title },
    ...slide.body.map((text, index) => ({ label: `正文 ${index + 1}`, text })),
    ...(slide.deliveryText
      ? [{ label: "送审核定文案", text: slide.deliveryText.quote }]
      : []),
    ...(slide.nativeRegions ?? []).flatMap((region, index) =>
      region.kind === "text" &&
      !regions.some((proposal) =>
        proposal.editIndex === undefined
          ? regionsOverlap(proposal.box, region.box)
          : proposal.editIndex === index,
      )
        ? [{ label: `现有可编辑区域 ${index + 1}`, text: region.text }]
        : [],
    ),
  ];
  return [...values].flatMap((value) => {
    const mentions = entries.flatMap((entry) => {
      const count = valuesIn(entry.text).filter(
        (token) => token === value,
      ).length;
      return count ? [{ ...entry, count }] : [];
    });
    return mentions.length ? [{ value, mentions }] : [];
  });
}

type RegionBox = PresentationNativeRegion["box"];

function selectionMatchesBox(selection: RegionBox, box: RegionBox) {
  if (selection.w === 4 && selection.h === 4) {
    const x = selection.x + 2,
      y = selection.y + 2;
    if (box.w * box.h > 5000) return false;
    return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
  }
  const width = Math.max(
    0,
    Math.min(selection.x + selection.w, box.x + box.w) -
      Math.max(selection.x, box.x),
  );
  const height = Math.max(
    0,
    Math.min(selection.y + selection.h, box.y + box.h) -
      Math.max(selection.y, box.y),
  );
  return width * height >= (box.w * box.h) / 2;
}
export function regionsOverlap(a: RegionBox, b: RegionBox) {
  return (
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
  );
}

export function mergePresentationRegions(
  prior: PresentationNativeRegion[] | undefined,
  proposed: PresentationNativeRegion[],
) {
  const existing = prior ?? [];
  const replaced = new Set<number>();
  const next: PresentationNativeRegion[] = [];
  for (const {
    editIndex,
    cleanBackground: _cleanBackground,
    sourceBox: _sourceBox,
    sourceBackground: _sourceBackground,
    ...item
  } of proposed) {
    const matches = existing.flatMap((old, index) =>
      (
        editIndex === undefined
          ? regionsOverlap(item.box, old.box)
          : index === editIndex
      )
        ? [index]
        : [],
    );
    if (matches.length > 1 || (editIndex !== undefined && !matches.length))
      return undefined;
    const index = matches[0];
    if (index === undefined) {
      next.push(item);
      continue;
    }
    if (replaced.has(index)) return undefined;
    const old = existing[index];
    if (needsTextureRepair(old)) return undefined;
    const a = item.box,
      b = old.box;
    if (
      editIndex === undefined &&
      (a.x > b.x || a.y > b.y || a.x + a.w < b.x + b.w || a.y + a.h < b.y + b.h)
    )
      return undefined;
    replaced.add(index);
    const moved = a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h;
    next.push({
      ...item,
      ...(old.kind === "text" &&
        item.kind === "text" &&
        old.texturedBackground && { texturedBackground: true as const }),
      ...(old.cleanBackground && { cleanBackground: true as const }),
      ...(!old.cleanBackground &&
        (old.sourceBox || moved) && {
          sourceBox: old.sourceBox ?? b,
          sourceBackground: old.sourceBackground ?? old.background,
        }),
    });
  }
  const merged = [
    ...existing.filter((_, index) => !replaced.has(index)),
    ...next,
  ];
  return merged.length <= 4 &&
    !merged.some((item, i) =>
      merged.slice(0, i).some((other) => regionsOverlap(item.box, other.box)),
    )
    ? merged
    : undefined;
}

function validNativeRegions(
  slide: Pick<PresentationSlide, "nativeRegions" | "sourceIds">,
  sources: ReadonlyMap<string, { kind: string; rows?: string[][] }>,
) {
  return slide.nativeRegions?.every((region, index, all) => {
    if (
      all.slice(0, index).some((item) => regionsOverlap(item.box, region.box))
    )
      return false;
    if (region.kind === "text") return true;
    if (region.box.w < 15 || region.box.h < 15) return false;
    const axis = region.appearance?.axis;
    if (axis) {
      const rows = sources.get(region.chart.sourceId)?.rows;
      const data = rows && readPresentationChart(region.chart, rows);
      if (
        !data ||
        data.series.some(({ values }) =>
          values.some((value) => value < axis.min || value > axis.max),
        ) ||
        (region.chart.type === "bar" && (axis.min > 0 || axis.max < 0))
      )
        return false;
    }
    return validSlideChart(
      {
        layout: "chart-right",
        chart: region.chart,
        sourceIds: slide.sourceIds,
      },
      sources,
    );
  });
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

export function layersOnNewBackground(
  regions: PresentationSlide["nativeRegions"],
  textureVerified = false,
) {
  return regions?.map((region) => {
    if (needsTextureRepair(region) && !textureVerified) return region;
    const { sourceBox, sourceBackground, ...layer } = region;
    return { ...layer, cleanBackground: true as const };
  });
}
