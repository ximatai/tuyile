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
        z.object({ kind: z.literal("image"), sourceId: z.uuid() }),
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

export function matchesSlideExpression(
  slide: {
    layout: string;
    body: string[];
    sourceIds: string[];
    expression?: SlideExpression;
    imageSourceId?: string;
    chart?: unknown;
  },
  sources: ReadonlyMap<string, Material>,
) {
  const expression = slide.expression;
  if (!expression) return true;
  const hasSource = (id: string) => slide.sourceIds.includes(id);
  if (
    !expression.evidence.every((item) => {
      const source = sources.get(item.sourceId);
      if (!hasSource(item.sourceId) || !source) return false;
      if (item.kind === "cell") return !!readExpressionCell(item, sources);
      if (item.kind === "quote")
        return source.kind === "text" && !!source.text?.includes(item.quote);
      return (
        source.kind === "image" && (!source.role || source.role === "content")
      );
    })
  )
    return false;
  const focus = expression.focus;
  if (!focus) return true;
  if (focus.kind === "visual")
    return slide.layout === "image-right" && !!slide.imageSourceId;
  if (slide.layout !== "text" || slide.imageSourceId || slide.chart)
    return false;
  if (focus.kind === "metrics") {
    const keys = focus.cells.map(
      (item) => `${item.sourceId}:${item.row}:${item.column}`,
    );
    return (
      new Set(keys).size === keys.length &&
      focus.cells.every((item) => {
        const datum = readExpressionCell(item, sources);
        return (
          hasSource(item.sourceId) &&
          !!datum &&
          datum.value.length <= 18 &&
          /^[+−-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?[%％]?$/.test(datum.value)
        );
      })
    );
  }
  const points =
    focus.kind === "sequence"
      ? focus.points
      : focus.columns.map((item) => item.point);
  return (
    new Set(points).size === points.length &&
    points.length === slide.body.length &&
    points.every((index) => !!slide.body[index])
  );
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

export function describeSlideEvidence(
  expression: SlideExpression,
  materials: ReadonlyArray<Material & { id: string; label: string }>,
) {
  const sources = new Map(materials.map((item) => [item.id, item]));
  return slideEvidence(expression).map((item) => {
    const label = sources.get(item.sourceId)?.label ?? "来源";
    if (item.kind === "image") return label;
    if (item.kind === "quote") return `${label} · 「${item.quote}」`;
    const data = readExpressionCell(item, sources);
    return data ? `${label} · ${data.label} = ${data.value}` : label;
  });
}
