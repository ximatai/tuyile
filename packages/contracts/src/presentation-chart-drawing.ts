import type { readPresentationChart } from "./presentation.js";

type Data = NonNullable<ReturnType<typeof readPresentationChart>>;
export const chartColors = ["2365A5", "D87948", "36967B"];
export function presentationChartDrawing(
  data: Data,
  type: "bar" | "line",
  width: number,
  height: number,
) {
  const pad = Math.max(12, width / 14);
  const plotWidth = width - 2 * pad;
  const plotHeight = height - 2 * pad;
  const low = Math.min(0, ...data.series.flatMap((series) => series.values));
  const high = Math.max(0, ...data.series.flatMap((series) => series.values));
  const y = (v: number) =>
    pad + plotHeight * (1 - (v - low) / (high - low || 1));
  const cell = plotWidth / data.labels.length;
  const x = (index: number) => pad + cell * (index + 0.5);
  const baseline = y(0);
  const valueWidth = (cell * 0.72) / data.series.length;
  const bars =
    type === "bar"
      ? data.series.flatMap((series, index) =>
          series.values.map((value, position) => ({
            x: x(position) - cell * 0.36 + index * valueWidth,
            y: Math.min(y(value), baseline),
            width: valueWidth * 0.91,
            height: Math.max(1, Math.abs(y(value) - baseline)),
            color: chartColors[index],
          })),
        )
      : [];
  const lines =
    type === "line"
      ? data.series.map((series, index) => ({
          points: series.values.map(
            (value, position) => [x(position), y(value)] as const,
          ),
          color: chartColors[index],
        }))
      : [];
  const stride = Math.ceil(data.labels.length / 7);
  return {
    axis: { x1: pad, x2: width - pad, y: baseline },
    labels: data.labels.flatMap((label, index) =>
      index % stride === 0
        ? [{ label: label.slice(0, 10), x: x(index), y: height - pad * 0.35 }]
        : [],
    ),
    bars,
    lines,
  };
}
