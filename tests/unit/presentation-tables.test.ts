import { expect, it } from "vitest";
import {
  parsePresentationTable,
  presentationTableRows,
  readPresentationChart,
} from "@tuyile/contracts";

it("rejects malformed and empty source tables as validation results", () => {
  expect(presentationTableRows.safeParse([]).success).toBe(false);
  expect(parsePresentationTable("Label,Count\nFirst,1,extra")).toBeUndefined();
});

it("preserves source labels and uses only validated numeric columns", () => {
  const rows = parsePresentationTable(
    'Team,Delivered\n"North, West",42\nSouth,-2.5',
  )!;
  const chart = {
    sourceId: "unused-by-the-parser",
    type: "bar" as const,
    labelColumn: 0,
    valueColumns: [1],
  };
  expect(readPresentationChart(chart, rows)).toEqual({
    labels: ["North, West", "South"],
    series: [{ name: "Delivered", values: [42, -2.5] }],
  });
  expect(
    readPresentationChart(chart, [
      ["Team", "Delivered"],
      ["East", "=2+2"],
    ]),
  ).toBeUndefined();
});

it("lays out concise points separately and keeps a wide image outside the copy column", async () => {
  const { layoutPresentationSlide } = await import("@tuyile/contracts");
  const slide = {
    id: "slide",
    title: "界面演示",
    layout: "image-right" as const,
    body: ["先把素材放上画布", "审阅方案并提交", "回到项目检查结果"],
    sourceIds: ["image"],
    imageSourceId: "image",
    x: 0,
    y: 0,
  };
  const layout = layoutPresentationSlide(slide, 3);
  const rows = layout.elements.filter(
    (element) => element.kind === "text" && slide.body.includes(element.text),
  );
  const illustration = layout.elements.find(
    (element) => element.kind === "image",
  )!;
  expect(rows).toHaveLength(3);
  for (const [i, row] of rows.entries()) {
    expect(row.box.x + row.box.w).toBeLessThan(illustration.box.x);
    if (rows[i + 1])
      expect(row.box.y + row.box.h).toBeLessThan(rows[i + 1].box.y);
  }
  expect(illustration.box.w).toBeGreaterThan(6);
});

it("preserves percentage-point labels and axis bounds in a converted chart", async () => {
  const { presentationChartDrawing } = await import("@tuyile/contracts");
  const drawing = presentationChartDrawing(
    {
      labels: ["1月", "6月"],
      series: [{ name: "准时率", values: [92.1, 96.4] }],
    },
    "line",
    330,
    220,
    {
      axis: { min: 90, max: 100, step: 2 },
      unit: "percent-points",
      decimals: 1,
      pointLabels: true,
      seriesColor: "113355",
      lineWidth: 2.5,
    },
  );
  expect(drawing.ticks.map((tick) => tick.label)).toEqual([
    "90.0%",
    "92.0%",
    "94.0%",
    "96.0%",
    "98.0%",
    "100.0%",
  ]);
  expect(drawing.pointLabels.map((tick) => tick.label)).toEqual([
    "92.1%",
    "96.4%",
  ]);
  expect(drawing.lines[0].color).toBe("113355");
});

it("finds the original percentage in canonical title and body when replacing the value", async () => {
  const { repeatedPresentationValues } = await import("@tuyile/contracts");
  const slide = {
    title: "6月准时率 96.4%",
    body: ["历史实绩 96.4％，复核值 96.4%", "未来门槛 97%", "其他 196.4%"],
  };
  expect(
    repeatedPresentationValues(slide, [
      {
        kind: "text",
        box: { x: 55, y: 30, w: 35, h: 15 },
        background: "FFF0C8",
        text: "97.0%",
        color: "000000",
        fontSize: 60,
        align: "center",
        bold: true,
        sourceValue: "96.4%",
      },
    ]),
  ).toEqual([
    {
      value: "96.4%",
      mentions: [
        { label: "标题", text: slide.title, count: 1 },
        { label: "正文 1", text: slide.body[0], count: 2 },
      ],
    },
  ]);
});

it("fits percent ticks in small charts and aligns labels over their own bars", async () => {
  const { presentationChartDrawing } = await import("@tuyile/contracts");
  const data = {
    labels: ["1月"],
    series: [
      { name: "A", values: [92.1] },
      { name: "B", values: [92.2] },
    ],
  };
  const appearance = {
    axis: { min: 90, max: 100, step: 2 },
    unit: "percent-points" as const,
    decimals: 1,
    pointLabels: true,
  };
  const small = presentationChartDrawing(data, "bar", 144, 81, appearance);
  expect(small.ticks.at(-1)).toMatchObject({ label: "100.0%" });
  expect(small.ticks.at(-1)!.x).toBeGreaterThanOrEqual(36);
  const chart = presentationChartDrawing(data, "bar", 360, 220, appearance);
  expect(chart.pointLabels.map(({ label }) => label)).toEqual([
    "92.1%",
    "92.2%",
  ]);
  for (const [index, mark] of chart.pointLabels.entries()) {
    const bar = chart.bars[index];
    expect(mark.x).toBeCloseTo(bar.x + bar.width / 2);
  }
});

it("matches grouped numbers and percentage spacing without treating the thousands group as a value", async () => {
  const { repeatedPresentationValues, presentationNativeRegion } =
    await import("@tuyile/contracts");
  const region = presentationNativeRegion.parse({
    kind: "text",
    box: { x: 55, y: 30, w: 35, h: 15 },
    background: "FFF0C8",
    text: "1,300",
    color: "000000",
    fontSize: 60,
    sourceValue: "1,200",
  });
  if (region.kind !== "text") throw new Error("Expected a text region");
  expect(
    repeatedPresentationValues(
      {
        title: "其中另有 200 个入口",
        body: ["合计1200台", "原表 1,200 台"],
      },
      [region],
    ),
  ).toEqual([
    {
      value: "1200",
      mentions: [
        { label: "正文 1", text: "合计1200台", count: 1 },
        { label: "正文 2", text: "原表 1,200 台", count: 1 },
      ],
    },
  ]);
  expect(
    repeatedPresentationValues({ title: "达标 96.4 %", body: [] }, [
      { ...region, kind: "text", sourceValue: "96.4%" },
    ]),
  ).toEqual([
    {
      value: "96.4%",
      mentions: [{ label: "标题", text: "达标 96.4 %", count: 1 }],
    },
  ]);
});

it("counts both protected sources before a slide revision can be adopted", async () => {
  const { presentationDraftProblems } = await import("@tuyile/contracts");
  const ids = Array.from(
    { length: 18 },
    (_, index) => `10000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  );
  const [originId, imageId, quoteId, ...sourceIds] = ids;
  const slide = {
    originId,
    title: "开展试点",
    body: ["待审批"],
    layout: "text" as const,
    sourceIds,
  };
  const context = {
    target: { id: originId },
    retainedImages: [{ slideId: originId, imageId }],
    retainedDeliverySources: [{ slideId: originId, sourceId: quoteId }],
    materials: sourceIds.map((id) => ({ id, kind: "text" as const })),
  };
  expect(presentationDraftProblems({ slides: [slide] }, context)).toEqual([
    expect.stringContaining("最多 16 个来源"),
  ]);
  expect(
    presentationDraftProblems(
      {
        slides: [{ ...slide, sourceIds: sourceIds.slice(1) }],
      },
      context,
    ),
  ).toEqual([]);
});

it("labels each series and supplies a numerical scale for charts without explicit styling", async () => {
  const { presentationChartDrawing } = await import("@tuyile/contracts");
  const chart = presentationChartDrawing(
    {
      labels: ["一月", "二月"],
      series: [
        { name: "实际", values: [12, 25] },
        { name: "预计", values: [17, 22] },
      ],
    },
    "line",
    320,
    180,
  );
  expect(chart.legend.map(({ name, color }) => [name, color])).toEqual([
    ["实际", chart.lines[0].color],
    ["预计", chart.lines[1].color],
  ]);
  expect(chart.ticks.map(({ label }) => label)).toEqual([
    "0",
    "5",
    "10",
    "15",
    "20",
    "25",
  ]);
});

it("keeps textured lettering in the original bitmap until cleanup and moves the transparent layer without a fill", async () => {
  const {
    layoutPresentationSlide,
    layersOnNewBackground,
    mergePresentationRegions,
  } = await import("@tuyile/contracts");
  const region = {
    kind: "text" as const,
    texturedBackground: true as const,
    text: "初样",
    background: "FFFFFF",
    color: "142A39",
    fontSize: 28,
    box: { x: 8, y: 30, w: 36, h: 15 },
  };
  const slide = {
    id: crypto.randomUUID(),
    x: 0,
    y: 0,
    title: "展签",
    layout: "text" as const,
    body: [],
    sourceIds: [],
    fullPageSourceId: crypto.randomUUID(),
    nativeRegions: [region],
  };
  expect(
    layoutPresentationSlide(slide, 1).elements.map((item) => item.kind),
  ).toEqual(["image"]);
  expect(layersOnNewBackground([region])).toEqual([region]);
  expect(
    mergePresentationRegions(
      [region],
      [{ ...region, editIndex: 0, text: "定稿" }],
    ),
  ).toBeUndefined();
  const clean = layersOnNewBackground([region], true);
  const moved = mergePresentationRegions(clean, [
    { ...region, editIndex: 0, text: "定稿", box: { ...region.box, x: 50 } },
  ]);
  const rendered = layoutPresentationSlide(
    { ...slide, nativeRegions: moved },
    1,
  ).elements;
  expect(rendered.map((item) => item.kind)).toEqual(["image", "text"]);
  expect(rendered[1]).toMatchObject({ text: "定稿" });
});
