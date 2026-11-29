import { z } from "zod";

export const presentationLayouts = [
  "cover",
  "section",
  "text",
  "image-right",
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
export const presentationMaterial = z.discriminatedUnion("kind", [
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
});

export const presentationSlide = slideContent.extend({
  id: z.uuid(),
  x: materialBase.shape.x,
  y: materialBase.shape.y,
});

export const presentationDraft = z.object({
  slides: z.array(slideContent).min(1).max(30),
  style: style.optional(),
});

export const presentationDocument = z
  .object({
    schemaVersion: z.literal(1),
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
}

export const presentationPlanningContext = z.object({
  target: z.object({ id: z.uuid() }).optional(),
  retainedImageId: z.uuid().optional(),
  materials: z.array(
    z.object({
      id: z.uuid(),
      kind: z.enum(["text", "image"]),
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
  return draft.slides.every(
    (slide) =>
      (!context.retainedImageId ||
        new Set([
          ...slide.sourceIds.filter((id) => id !== slide.imageSourceId),
          context.retainedImageId,
        ]).size <= 16) &&
      slide.sourceIds.every((source) => sources.has(source)) &&
      (slide.layout !== "image-right" || !!slide.imageSourceId) &&
      (!slide.imageSourceId ||
        (["cover", "image-right"].includes(slide.layout) &&
          slide.sourceIds.includes(slide.imageSourceId) &&
          sources.get(slide.imageSourceId)?.kind === "image" &&
          (!sources.get(slide.imageSourceId)?.role ||
            sources.get(slide.imageSourceId)?.role === "content"))),
  );
}

export const presentationRenderInput = z.object({
  slide: presentationSlide,
  page: z.number().int().min(1).max(30),
  style: style.optional(),
  materials: z.array(presentationMaterial).max(3),
});
export type PresentationRenderInput = z.infer<typeof presentationRenderInput>;

export function retainSlideImage<T extends PresentationDraft["slides"][number]>(
  proposal: T,
  original: PresentationSlide,
): T {
  if (!original.imageSourceId) return proposal;
  return {
    ...proposal,
    imageSourceId: original.imageSourceId,
    layout: original.layout,
    sourceIds: [
      ...new Set([
        ...proposal.sourceIds.filter((id) => id !== proposal.imageSourceId),
        original.imageSourceId,
      ]),
    ],
  };
}
