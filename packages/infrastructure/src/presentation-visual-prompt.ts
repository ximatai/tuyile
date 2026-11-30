import {
  describeSlideEvidence,
  deliveryEvidenceBox,
  deliveryHeadingBox,
  hasDeliveryEvidence,
  needsTextureRepair,
  readPresentationChart,
  type PresentationDocument,
  type PresentationSlide,
} from "@tuyile/contracts";

function useProtectedLayout(page: PresentationSlide) {
  return !page.nativeRegions?.length || !!page.protectedVisual;
}

export function fullPageVisualState(
  document: PresentationDocument,
  page: PresentationSlide,
) {
  const assetId = (sourceId?: string) => {
    const material = document.materials.find((item) => item.id === sourceId);
    return material?.kind === "image" ? material.assetId : null;
  };
  return {
    deliveryProtectionVersion: useProtectedLayout(page) ? 1 : 0,
    fullPageSourceId: page.fullPageSourceId ?? null,
    imageSourceId: page.imageSourceId ?? null,
    fullPageAssetId: assetId(page.fullPageSourceId),
    imageAssetId: assetId(page.imageSourceId),
    sourceIds: page.sourceIds,
    deliveryText: page.deliveryText ?? null,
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
    page.fullPageSourceId &&
    document.materials.some(
      (m) =>
        m.id === page.fullPageSourceId &&
        m.kind === "image" &&
        m.assetId === referenceIds[0],
    )
      ? "第 1 张图是本页当前底图。在该底图上只修改用户指定内容，保留其他构图和内容。"
      : "生成一整张平面正视的 16:9 演示幻灯片，用于会议投影。自主安排字体、构图、图片、数据和留白。不要画显示器外框。",
    "只在未预留的空间绘制内容。不得把待审、拟议、试点申请和未来门槛写成已批准、已实施或已达标，也不要擅自改变否定和不等号。",
    ...(useProtectedLayout(page) && hasDeliveryEvidence(page)
      ? [
          `区域 ${JSON.stringify(deliveryEvidenceBox)} 是放置原始证据图的预留区域（以页面百分比计量，左上为原点）。图一乐会覆盖这块区域。不要在页面任何位置重画界面、证据截图、按钮或截图内文字。说明文字放在其左侧。`,
        ]
      : []),
    ...(useProtectedLayout(page) && page.deliveryText
      ? [
          `区域 ${JSON.stringify(deliveryHeadingBox)} 是核定文案的整宽标题栏（百分比）。图一乐会写入核定原句。把该区域留空；页面其余部分不要重写该核定语句，尤其不要另写审批状态。`,
        ]
      : []),
    "仅使用已保存的页面信息。准确保留正文、数字、单位、类别和图表数值。证据原文仅供核对，不要照抄成长段落。",
    "参考用途：content 是实物或截图证据；cover-reference、page-reference 仅参考构图或风格；page-draft 是上一稿。不可把参考风格图当成事实。",
    JSON.stringify({
      title:
        useProtectedLayout(page) && page.deliveryText ? undefined : page.title,
      headingPlacedByPlatform: useProtectedLayout(page)
        ? page.deliveryText?.quote
        : undefined,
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
    ...(page.nativeRegions?.length
      ? [
          "正在修改具有独立图层的背景。下列矩形由系统放置可编辑对象，只绘制背景，请勿重复画出这些对象：" +
            JSON.stringify(
              page.nativeRegions.map((region) => ({
                现位置: region.box,
                要清除旧字或图形并延续周边背景的位置:
                  region.sourceBox ?? region.box,
              })),
            ),
        ]
      : []),
    ...(page.nativeRegions?.some(needsTextureRepair)
      ? [
          "纹理文字拆层：清除指定旧字的全部笔画、阴影、底框；用织纹、照片或渐变的连续纹理修复其下方，待叠字区也需要完整纹理，不能留白。页面其他内容依照改图指令保留。",
        ]
      : []),
    creativePrompt,
  ].join("\n");
}
