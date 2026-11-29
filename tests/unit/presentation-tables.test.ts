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
