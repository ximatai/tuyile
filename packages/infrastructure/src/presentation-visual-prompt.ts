import {
  describeSlideEvidence,
  readPresentationChart,
  type PresentationDocument,
  type PresentationSlide,
} from "@tuyile/contracts";

export function fullPageVisualState(
  document: PresentationDocument,
  page: PresentationSlide,
) {
  const assetId = (sourceId?: string) => {
    const material = document.materials.find((item) => item.id === sourceId);
    return material?.kind === "image" ? material.assetId : null;
  };
  return {
    fullPageSourceId: page.fullPageSourceId ?? null,
    imageSourceId: page.imageSourceId ?? null,
    fullPageAssetId: assetId(page.fullPageSourceId),
    imageAssetId: assetId(page.imageSourceId),
    sourceIds: page.sourceIds,
    nativeRegions: page.nativeRegions ?? [],
  };
}

export function fullPageVisualPrompt(
  document: PresentationDocument,
  page: PresentationSlide,
  referenceIds: string[],
  creativePrompt: string,
) {
  const tables = new Map(
    document.materials.flatMap((item) =>
      item.kind === "data" ? [[item.id, item.rows] as const] : [],
    ),
  );
  const chart = page.chart && tables.get(page.chart.sourceId);
  const referenceRoles = referenceIds.map((id, index) => {
    const source = document.materials.find(
      (item) => item.kind === "image" && item.assetId === id,
    );
    return {
      index: index + 1,
      role:
        source?.kind === "image" ? (source.role ?? "content") : "unavailable",
    };
  });
  return [
    "生成一整张平面正视的 16:9 演示幻灯片，用于会议投影。自主安排字体、构图、图片、数据和留白。不要画显示器外框。",
    "仅使用已保存的页面信息。准确保留正文、数字、单位、类别和图表数值。证据原文仅供核对，不要照抄成长段落。",
    "参考用途：content 是实物或截图证据；cover-reference、page-reference 仅参考构图或风格；page-draft 是上一稿。不可把参考风格图当成事实。",
    JSON.stringify({
      title: page.title,
      body: page.body,
      layout: page.layout,
      theme: document.style,
      chart: page.chart &&
        chart && {
          type: page.chart.type,
          ...readPresentationChart(page.chart, chart),
        },
      evidence:
        page.expression &&
        describeSlideEvidence(page.expression, document.materials),
      referenceRoles,
      nativeRevisions: page.nativeRegions?.map((region) => {
        if (region.kind === "text") return region.text;
        const rows = tables.get(region.chart.sourceId);
        return rows && readPresentationChart(region.chart, rows);
      }),
    }),
    creativePrompt,
  ].join("\n");
}
