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

it("keeps the main screenshot's evidence scope as editable slide text", () => {
  const slide = {
    ...document.slides[0],
    layout: "image-right" as const,
    imageSourceId: imageId,
    sourceIds: [imageId, evidenceId],
    body: ["选择场地，点击 Create hold。"],
    expression: {
      purpose: "orient" as const,
      evidence: [
        {
          kind: "image" as const,
          sourceId: imageId,
          scope: "截图展示到 Create hold 入口。",
          followUpSourceId: evidenceId,
          followUpScope: "保存、发布和交接见值班手册。",
        },
      ],
      focus: { kind: "visual" as const },
    },
  };
  const screenshot = {
    id: imageId,
    assetId: imageId,
    kind: "image" as const,
    label: "已选场地界面",
    x: 0,
    y: 0,
  };
  const manual = {
    id: evidenceId,
    kind: "text" as const,
    label: "值班手册",
    text: "管理员核对后发布校内通知。",
    x: 0,
    y: 0,
  };
  const workspace = presentationDocument.parse({
    schemaVersion: 1,
    slides: [slide],
    materials: [screenshot, manual],
  });
  const input = presentationPageRenderInput(workspace, slide, 2);
  expect(input.materials).toEqual([screenshot, manual]);
  const elements = layoutPresentationSlide(slide, 2, input).elements;
  expect(elements).toContainEqual(
    expect.objectContaining({
      kind: "text",
      text: "图示范围：截图展示到 Create hold 入口。\n后续：保存、发布和交接见值班手册。 · 值班手册",
    }),
  );
  expect(describeSlideEvidence(slide.expression, workspace.materials)).toEqual([
    "已选场地界面 · 截图展示到 Create hold 入口。 · 保存、发布和交接见值班手册。 · 后续依据：值班手册",
  ]);
  const projection = presentationDocument.parse({
    ...workspace,
    slides: [
      {
        ...slide,
        body: [...slide.body, "仅展示认领前状态。"],
        projectOriginal: true,
      },
    ],
  });
  const projected = layoutPresentationSlide(
    projection.slides[0],
    2,
    projection,
  ).elements;
  const updated = retainSlideImage(
    {
      title: "新版",
      body: ["更新说明"],
      sourceIds: [],
      layout: "text" as const,
    },
    projection.slides[0],
  );
  expect(updated.sourceIds).toEqual([imageId, evidenceId]);
  expect(
    layoutPresentationSlide(
      { ...projection.slides[0], ...updated },
      2,
      projection,
    ).elements,
  ).toContainEqual(
    expect.objectContaining({ text: expect.stringContaining("值班手册") }),
  );
  const decorated = {
    ...projection,
    materials: [
      ...projection.materials,
      { ...screenshot, id: slideId, role: "header" as const },
    ],
  };
  expect(
    presentationPageRenderInput(decorated, projection.slides[0], 2).materials,
  ).toEqual(projection.materials);
  const pictures = projected.filter((element) => element.kind === "image");
  expect(pictures).toHaveLength(1);
  expect(pictures[0].sourceId).toBe(imageId);
  expect(pictures[0].box.w).toBeGreaterThan(9.5);
  expect(pictures[0].box.h).toBeGreaterThan(5.5);
  expect(
    projected.some(
      (element) =>
        element.kind === "text" && element.text.includes("仅展示认领前状态。"),
    ),
  ).toBe(true);
  expect(
    projected.some(
      (element) => element.kind === "text" && element.text.includes("值班手册"),
    ),
  ).toBe(true);
  const forged = { ...slide, sourceIds: [imageId] };
  expect(
    presentationDocument.safeParse({ ...workspace, slides: [forged] }).success,
  ).toBe(false);
  const legacy = {
    ...slide,
    body: [],
    expression: {
      ...slide.expression,
      evidence: [{ ...slide.expression.evidence[0], followUpScope: undefined }],
    },
  };
  const prior = presentationDocument.parse({ ...workspace, slides: [legacy] });
  const priorElements = layoutPresentationSlide(
    prior.slides[0],
    2,
    prior,
  ).elements;
  const priorCaption = priorElements.find(
    (element) =>
      element.kind === "text" && element.text.includes("后续依据：值班手册"),
  );
  const priorPicture = priorElements.find(
    (element) => element.kind === "image",
  );
  expect(priorCaption).toBeDefined();
  expect(priorPicture!.box.y + priorPicture!.box.h).toBeLessThan(
    priorCaption!.box.y,
  );
  expect(
    draftMatchesPresentationSources(
      { slides: [legacy] },
      { materials: prior.materials },
    ),
  ).toBe(false);
});

it("renders protected metrics from the table in a composed page and its review snapshot", () => {
  const page = {
    ...document.slides[0],
    fullPageSourceId: imageId,
    protectedVisual: true as const,
    nativeMetrics: true as const,
  };
  const snapshot = presentationPageRenderInput(document, page, 1);
  const rendered = layoutPresentationSlide(page, 1, snapshot);
  expect(rendered.elements).toContainEqual(
    expect.objectContaining({ kind: "text", text: "78%" }),
  );
  const legacy = layoutPresentationSlide(
    { ...page, nativeMetrics: undefined },
    1,
    snapshot,
  );
  expect(legacy.elements.filter((item) => item.kind === "text")).toHaveLength(
    0,
  );
});
