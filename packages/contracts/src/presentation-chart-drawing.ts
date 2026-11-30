import type {
  PresentationChartAppearance,
  readPresentationChart,
} from "./presentation.js";

type Data = NonNullable<ReturnType<typeof readPresentationChart>>;
export const chartColors = ["2365A5", "D87948", "36967B"];
export function presentationChartDrawing(
  data: Data,
  type: "bar" | "line",
  width: number,
  height: number,
  appearance?: PresentationChartAppearance,
) {
  const values = data.series.flatMap((series) => series.values);
  const range = appearance?.axis;
  const low = range?.min ?? Math.min(0, ...values);
  const high = range?.max ?? (Math.max(0, ...values) || (low === 0 ? 1 : 0));
  const step = range?.step ?? (high - low) / 5;
  const format = (value: number) =>
    (appearance?.decimals === undefined
      ? String(Math.round(value * 1e6) / 1e6)
      : value.toFixed(appearance.decimals)) +
    (appearance?.unit === "percent-points" ? "%" : "");
  const tickValues = step
    ? Array.from(
        { length: 1 + Math.floor((high - low) / step + 1e-8) },
        (_, index) => low + step * index,
      )
    : [];
  const pad = Math.max(12, Math.min(width, height) / 14);
  const axisWidth = Math.max(
    0,
    ...tickValues.map((value) => format(value).length * 6 + 5),
  );
  const left = Math.max(pad, Math.min(axisWidth, width * 0.45));
  const top = appearance?.pointLabels ? Math.max(pad, 17) : pad;
  const plotWidth = width - left - pad;
  const legendHeight = data.series.length > 1 ? 15 : 0;
  const plotHeight = height - top - pad - legendHeight;
  const y = (v: number) =>
    top + plotHeight * (1 - (v - low) / (high - low || 1));
  const cell = plotWidth / data.labels.length;
  const x = (index: number) => left + cell * (index + 0.5);
  const baseline = y(Math.max(low, Math.min(high, 0)));
  const colorFor = (index: number) =>
    index === 0
      ? (appearance?.seriesColor ?? chartColors[index])
      : chartColors[index];
  const tickStride = Math.max(
    1,
    Math.ceil(10 / (step ? (plotHeight * step) / (high - low) : 10)),
  );
  const ticks = tickValues.flatMap((value, index) =>
    index === 0 ||
    index === tickValues.length - 1 ||
    (index % tickStride === 0 && tickValues.length - 1 - index >= tickStride)
      ? [{ label: format(value), x: left - 3, y: y(value) }]
      : [],
  );

  const valueWidth = (cell * 0.72) / data.series.length;
  const barLeft = (category: number, series: number) =>
    x(category) - cell * 0.36 + series * valueWidth;
  const pointLabels: { label: string; x: number; y: number }[] = [];
  if (appearance?.pointLabels) {
    for (const [seriesIndex, series] of data.series.entries()) {
      for (const [index, value] of series.values.entries()) {
        const bar = type === "bar";
        const negative = bar && y(value) > baseline;
        const mark = {
          label: format(value),
          x: bar ? barLeft(index, seriesIndex) + valueWidth * 0.455 : x(index),
          y: y(value) + (negative ? 10 : -4),
        };
        if (
          mark.x - mark.label.length * 3 < left ||
          mark.x + mark.label.length * 3 > width ||
          mark.y > height - 10 ||
          pointLabels.some(
            (other) =>
              Math.abs(other.x - mark.x) <
                3 * (other.label.length + mark.label.length) + 2 &&
              Math.abs(other.y - mark.y) < 11,
          )
        )
          continue;
        pointLabels.push(mark);
      }
    }
  }
  const bars =
    type === "bar"
      ? data.series.flatMap((series, index) =>
          series.values.map((value, position) => ({
            x: barLeft(position, index),
            y: Math.min(y(value), baseline),
            width: valueWidth * 0.91,
            height: Math.max(1, Math.abs(y(value) - baseline)),
            color: colorFor(index),
          })),
        )
      : [];
  const lines =
    type === "line"
      ? data.series.map((series, index) => ({
          points: series.values.map(
            (value, position) => [x(position), y(value)] as const,
          ),
          color: colorFor(index),
        }))
      : [];
  const stride = Math.ceil(data.labels.length / 7);
  return {
    legend: legendHeight
      ? data.series.map((series, index) => {
          const column = width / data.series.length;
          return {
            name: series.name,
            color: colorFor(index),
            x: index * column + 3,
            y: height - 3,
            textWidth: Math.min(
              column - 15,
              [...series.name].reduce(
                (n, c) => n + (c.charCodeAt(0) > 255 ? 9 : 5.5),
                0,
              ),
            ),
          };
        })
      : [],
    axis: { x1: left, x2: width - pad, y: baseline },
    labels: data.labels.flatMap((label, index) =>
      index % stride === 0
        ? [
            {
              label: label.slice(0, 10),
              x: x(index),
              y: height - legendHeight - pad * 0.35,
            },
          ]
        : [],
    ),
    bars,
    lines,
    ticks,
    pointLabels,
    lineWidth: appearance?.lineWidth ?? 2,
  };
}
