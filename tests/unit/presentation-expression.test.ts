import { expect, it } from "vitest";
import {
  describeSlideEvidence,
  draftMatchesPresentationSources,
  hasProtectedPresentationVisual,
  layoutPresentationSlide,
  presentationDraft,
  presentationPageRenderInput,
  presentationPreflight,
  presentationDocument,
  retainSlideImage,
  type PresentationDocument,
} from "@tuyile/contracts";

const quote = "Only the pilot was approved.";
const evidenceId = "00000000-0000-4000-8000-000000000001";
const tableId = "00000000-0000-4000-8000-000000000002";
const slideId = "00000000-0000-4000-8000-000000000003";
const imageId = "00000000-0000-4000-8000-000000000004";
const cell = { sourceId: tableId, row: 1, column: 1 };
const document: PresentationDocument = {
  schemaVersion: 1,
  materials: [
    { kind: "text", id: evidenceId, label: "Brief", text: quote, x: 0, y: 0 },
    {
      kind: "data",
      id: tableId,
      label: "Actuals",
      x: 0,
      y: 0,
      rows: [
        ["Batch", "Coverage"],
        ["Pilot", "78%"],
      ],
    },
  ],
  slides: [
    {
      id: slideId,
      x: 400,
      y: 0,
      title: "Pilot coverage",
      layout: "text",
      body: [quote],
      sourceIds: [evidenceId, tableId],
      expression: {
        purpose: "decision",
        evidence: [
          { kind: "quote", sourceId: evidenceId, quote },
          { kind: "cell", ...cell },
        ],
        focus: { kind: "metrics", cells: [cell] },
      },
    },
  ],
};

it("reads the editable number from the source table and rejects invented evidence", () => {
  const checked = presentationDocument.parse(document);
  const layout = layoutPresentationSlide(checked.slides[0], 1, checked);
  expect(layout.elements).toContainEqual(
    expect.objectContaining({ kind: "text", text: "78%", bold: true }),
  );
  expect(layout.elements).toContainEqual(
    expect.objectContaining({ kind: "text", text: "Pilot · Coverage" }),
  );
  for (const evidence of [
    { kind: "quote", sourceId: evidenceId, quote: "The rollout was approved." },
    { kind: "cell", ...cell, row: 2 },
    { kind: "image", sourceId: evidenceId },
  ]) {
    const invalid = structuredClone(document);
    invalid.slides[0].expression!.evidence = [evidence] as never;
    expect(presentationDocument.safeParse(invalid).success).toBe(false);
  }
});

it("drops an incompatible focus when retaining a cover visual", () => {
  const slide = document.slides[0];
  const result = retainSlideImage(
    {
      ...slide,
      layout: "image-right",
      imageSourceId: imageId,
      expression: {
        purpose: "explain",
        evidence: [],
        focus: { kind: "visual" },
      },
    },
    { ...slide, layout: "cover", imageSourceId: imageId },
  );
  expect(result.layout).toBe("cover");
  expect(result.expression).toEqual({ purpose: "explain", evidence: [] });
});

it("reports structured gaps and preserves metrics in the page render snapshot", () => {
  const current = structuredClone(document);
  const slide = current.slides[0];
  slide.expression!.gaps = ["缺少全年口径"];
  slide.expression!.evidence = [];
  const input = presentationPageRenderInput(current, slide, 1);
  expect(input.materials.map(({ id }) => id)).toEqual([tableId]);
  expect(layoutPresentationSlide(slide, 1, input)).toEqual(
    layoutPresentationSlide(slide, 1, current),
  );
  expect(describeSlideEvidence(slide.expression!, current.materials)).toEqual([
    "Actuals · Pilot · Coverage = 78%",
  ]);
  expect(presentationPreflight(current)[0].issues).toContain("仍有待确认内容");
  expect(hasProtectedPresentationVisual(slide)).toBe(true);
});

it("rejects a new foreground visual when the selected revision keeps the original", () => {
  const proposed = {
    originId: slideId,
    title: "New screenshot",
    layout: "image-right" as const,
    body: [],
    imageSourceId: imageId,
    sourceIds: [imageId],
    expression: {
      purpose: "explain",
      evidence: [{ kind: "image", sourceId: imageId }],
      focus: { kind: "visual" },
    } as const,
  };
  const draft = presentationDraft.parse({ slides: [proposed] });
  expect(
    draftMatchesPresentationSources(draft, {
      retainedImageId: tableId,
      materials: [{ id: imageId, kind: "image" }],
    }),
  ).toBe(false);
  expect(
    draftMatchesPresentationSources(draft, {
      retainedImageId: imageId,
      materials: [{ id: imageId, kind: "image" }],
    }),
  ).toBe(true);
});

it("keeps a bilingual one-line screenshot caption in the wide visual layout", () => {
  const slide = {
    ...document.slides[0],
    layout: "image-right" as const,
    imageSourceId: imageId,
    body: ["打开 Excursion queue，找到 Needs owner，点击 Claim lot。"],
    expression: {
      purpose: "orient" as const,
      evidence: [],
      focus: { kind: "visual" as const },
    },
  };
  const elements = layoutPresentationSlide(slide, 1).elements;
  expect(
    elements.find((element) => element.kind === "image")?.box.w,
  ).toBeGreaterThan(10);
  expect(
    elements.find(
      (element) => element.kind === "text" && element.text === slide.body[0],
    )?.box.y,
  ).toBeGreaterThan(6);
});
