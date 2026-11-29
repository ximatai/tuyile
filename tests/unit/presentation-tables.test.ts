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
