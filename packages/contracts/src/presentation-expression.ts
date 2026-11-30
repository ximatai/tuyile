import { z } from "zod";

const expressionText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]*$/u);
const label = expressionText(40);
const cell = {
  sourceId: z.uuid(),
  row: z.number().int().min(1).max(40),
  column: z.number().int().min(0).max(7),
};
const point = z.number().int().min(0).max(5);
export const slideExpression = z.object({
  purpose: z.enum([
    "explain",
    "compare",
    "sequence",
    "trend",
    "decision",
    "orient",
  ]),
  evidence: z
    .array(
      z.discriminatedUnion("kind", [
        z.object({
          kind: z.literal("quote"),
          sourceId: z.uuid(),
          quote: expressionText(240),
        }),
        z.object({ kind: z.literal("cell"), ...cell }),
        z.object({
          kind: z.literal("image"),
          sourceId: z.uuid(),
          followUpSourceId: z.uuid().optional(),
          followUpScope: expressionText(45)
            .refine((value) => !/[\r\n]/u.test(value))
            .optional(),
          scope: expressionText(50)
            .refine((value) => !/[\r\n]/u.test(value))
            .optional(),
        }),
      ]),
    )
    .max(8),
  gaps: z.array(expressionText(180)).max(4).optional(),
  focus: z
    .discriminatedUnion("kind", [
      z.object({
        kind: z.literal("metrics"),
        cells: z.array(z.object(cell)).min(1).max(3),
      }),
      z.object({
        kind: z.literal("comparison"),
        columns: z.tuple([
          z.object({ label, point }),
          z.object({ label, point }),
        ]),
      }),
      z.object({
        kind: z.literal("sequence"),
        points: z.array(point).min(2).max(4),
      }),
      z.object({ kind: z.literal("visual") }),
    ])
    .optional(),
});
export type SlideExpression = z.infer<typeof slideExpression>;
type Material = {
  kind: string;
  role?: string;
  text?: string;
  rows?: string[][];
};
type Cell = z.infer<z.ZodObject<typeof cell>>;

export function readExpressionCell(
  reference: Cell,
  materials: ReadonlyMap<string, Material>,
) {
  const source = materials.get(reference.sourceId);
  const value =
    source?.kind === "data"
      ? source.rows?.[reference.row]?.[reference.column]
      : undefined;
  const columnLabel = source?.rows?.[0]?.[reference.column];
  return value && columnLabel
    ? {
        value,
        label:
          reference.column === 0
            ? columnLabel
            : [source?.rows?.[reference.row]?.[0], columnLabel]
                .filter(Boolean)
                .join(" · "),
      }
    : undefined;
}

type ExpressionSlide = {
  layout: string;
  body: string[];
  sourceIds: string[];
  expression?: SlideExpression;
  imageSourceId?: string;
  chart?: unknown;
};

export function matchesSlideExpression(
  slide: ExpressionSlide,
  sources: ReadonlyMap<string, Material>,
) {
  return !slideExpressionProblem(slide, sources);
}

export function slideExpressionProblem(
  slide: ExpressionSlide,
  sources: ReadonlyMap<string, Material>,
  requireFollowUpScope = false,
) {
  const expression = slide.expression;
  if (!expression) return undefined;
  const hasSource = (id: string) => slide.sourceIds.includes(id);
  for (const [index, item] of expression.evidence.entries()) {
    const path = `evidence.${index}`;
    const source = sources.get(item.sourceId);
    if (!hasSource(item.sourceId) || !source)
      return `${path}.sourceId · 只能引用授权且列入 sourceIds 的素材。`;
    if (item.kind === "cell" && !readExpressionCell(item, sources))
      return `${path} · 使用有效表格单元格，数据行从 1 开始。`;
    if (
      item.kind === "quote" &&
      (source.kind !== "text" || !source.text?.includes(item.quote))
    )
      return `${path}.quote · 必须与文字素材的连续原文完全一致。`;
    if (
      item.kind === "image" &&
      (source.kind !== "image" || (source.role && source.role !== "content"))
    )
      return `${path} · 只能引用内容图作为图片证据。`;
    if (
      item.kind === "image" &&
      item.followUpSourceId &&
      (!item.scope ||
        !hasSource(item.followUpSourceId) ||
        sources.get(item.followUpSourceId)?.kind !== "text")
    )
      return `${path}.followUpSourceId · 先写明截图范围，再引用 sourceIds 中支持画面外内容的文字材料。`;
    if (
      requireFollowUpScope &&
      item.kind === "image" &&
      item.followUpSourceId &&
      !item.followUpScope
    )
      return `${path}.followUpScope · 写明后续由文字材料支持的具体动作和文档类型。`;
    if (item.kind === "image" && item.followUpScope && !item.followUpSourceId)
      return `${path}.followUpSourceId · 为后续动作指定授权的文字材料。`;
  }
  const focus = expression.focus;
  if (!focus) return undefined;
  if (focus.kind === "visual")
    return slide.layout === "image-right" && slide.imageSourceId
      ? undefined
      : "focus · visual 仅适用于有内容图的 image-right 页面。";
  if (slide.layout !== "text" || slide.imageSourceId || slide.chart)
    return "focus · metrics、sequence 或 comparison 只用于没有主图和图表的 text 页面。";
  if (focus.kind === "metrics") {
    const keys = focus.cells.map(
      (item) => `${item.sourceId}:${item.row}:${item.column}`,
    );
    const valid =
      new Set(keys).size === keys.length &&
      focus.cells.every((item) => {
        const datum = readExpressionCell(item, sources);
        return (
          hasSource(item.sourceId) &&
          !!datum &&
          datum.value.length <= 18 &&
          /^[+−-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?[%％]?$/.test(datum.value)
        );
      });
    return valid
      ? undefined
      : "focus.cells · 使用已引用表格中的互不重复的数值单元格。";
  }
  const points =
    focus.kind === "sequence"
      ? focus.points
      : focus.columns.map((item) => item.point);
  const valid =
    new Set(points).size === points.length &&
    points.length === slide.body.length &&
    points.every((index) => !!slide.body[index]);
  return valid
    ? undefined
    : "focus · 正文索引从 0 开始，须不重复地覆盖全部 body。";
}

export function slideEvidence(
  expression: SlideExpression,
): SlideExpression["evidence"] {
  const evidence = [...expression.evidence];
  if (expression.focus?.kind === "metrics")
    for (const cell of expression.focus.cells)
      if (
        !evidence.some(
          (item) =>
            item.kind === "cell" &&
            item.sourceId === cell.sourceId &&
            item.row === cell.row &&
            item.column === cell.column,
        )
      )
        evidence.push({ kind: "cell", ...cell });
  return evidence;
}

export function mainImageEvidence(
  slide: Pick<ExpressionSlide, "expression" | "imageSourceId">,
) {
  return slide.expression?.evidence.find(
    (
      item,
    ): item is Extract<
      SlideExpression["evidence"][number],
      { kind: "image" }
    > =>
      item.kind === "image" &&
      item.sourceId === slide.imageSourceId &&
      !!item.scope,
  );
}

export function describeSlideEvidence(
  expression: SlideExpression,
  materials: ReadonlyArray<Material & { id: string; label: string }>,
) {
  const sources = new Map(materials.map((item) => [item.id, item]));
  return slideEvidence(expression).map((item) => {
    const label = sources.get(item.sourceId)?.label ?? "来源";
    if (item.kind === "image") {
      const followUp =
        item.followUpSourceId && sources.get(item.followUpSourceId)?.label;
      return [
        label,
        item.scope,
        item.followUpScope,
        followUp && `后续依据：${followUp}`,
      ]
        .filter(Boolean)
        .join(" · ");
    }
    if (item.kind === "quote") return `${label} · 「${item.quote}」`;
    const data = readExpressionCell(item, sources);
    return data ? `${label} · ${data.label} = ${data.value}` : label;
  });
}
