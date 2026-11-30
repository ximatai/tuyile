import {
  describeSlideEvidence,
  deliveryEvidenceBox,
  deliveryHeadingBox,
  deliveryMetricsBox,
  regionsOverlap,
  hasDeliveryEvidence,
  needsTextureRepair,
  readExpressionCell,
  readPresentationChart,
  type PresentationDocument,
  type PresentationSlide,
} from "@tuyile/contracts";

function useProtectedLayout(page: PresentationSlide) {
  return !page.nativeRegions?.length || !!page.protectedVisual;
}

function protectMetrics(page: PresentationSlide) {
  return (
    useProtectedLayout(page) &&
    page.expression?.focus?.kind === "metrics" &&
    !page.nativeRegions?.some(
      (region) =>
        regionsOverlap(region.box, deliveryMetricsBox) ||
        (region.sourceBox &&
          regionsOverlap(region.sourceBox, deliveryMetricsBox)),
    )
  );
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
    deliveryProtectionVersion: protectMetrics(page)
      ? 2
      : useProtectedLayout(page)
        ? 1
        : 0,
    fullPageSourceId: page.fullPageSourceId ?? null,
    imageSourceId: page.imageSourceId ?? null,
    fullPageAssetId: assetId(page.fullPageSourceId),
    imageAssetId: assetId(page.imageSourceId),
    sourceIds: page.sourceIds,
    deliveryText: page.deliveryText ?? null,
    evidence: page.expression
      ? describeSlideEvidence(page.expression, document.materials)
      : [],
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
  const focus = page.expression?.focus;
  const nativeHeading = useProtectedLayout(page) && page.deliveryText?.quote;
  const sources = new Map(
    document.materials.map((source) => [source.id, source]),
  );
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
          `区域 ${JSON.stringify(deliveryEvidenceBox)} 是放置原始证据图的预留区域（以页面百分比计量，左上为原点）。平台叠加截图及图注。${nativeHeading ? "" : "标题、"}正文、图例、线条和装饰全部收在左栏（从左边缘到页面宽度的 48%），右侧从顶到底只延续背景底色或纹理。不要画预留框、卡片、描边、投影、占位标签、跨栏页脚或通栏横幅。不要重画界面、按钮或截图内文字。左栏只做文字说明，不画第二个工作台、透视屏幕、窗口、控件或模拟截图。改已有底图时，清除其中仿造该证据的界面。`,
        ]
      : []),
    ...(protectMetrics(page)
      ? [
          `页面高度 26% 到 58% 的整宽区域由系统写入原表指标和名称。此横带只延续背景，不画框或文字；${nativeHeading ? "在下方排解释" : "在上方排标题，下方排解释"}，不要重复指标卡。`,
        ]
      : []),
    ...(nativeHeading
      ? [
          `区域 ${JSON.stringify(deliveryHeadingBox)} 是核定文案的整宽标题栏（百分比）。系统单独排标题。本次仅生成无标题正文底图，顶部从 0% 到 18% 只延续底色，首个正文对象从 19% 高度以下开始。不要生成标题、副标题、引题或重述正文的摘要，直接从正文开始。改已有底图时，清除底图中重复的标题和残留笔画。`,
        ]
      : []),
    "仅使用已保存的页面信息。准确保留正文、数字、单位、类别和图表数值。只绘制本页分给底图的内容。流程中的状态、动作和否定条件须对应正确的步骤；箭头、分组和括线也须表达相同含义。图示的对象和行业须与材料一致。不要添加资料清单、证据栏、文件名或核验摘录。",
    "参考用途：content 是实物或截图证据；cover-reference、page-reference 仅参考构图或风格；page-draft 是上一稿。不可把参考风格图当成事实。",
    JSON.stringify({
      title: nativeHeading ? undefined : page.title,
      body: nativeHeading
        ? page.body
            .map((item) =>
              item
                .split(/\r?\n/)
                .filter((line) => line.trim() !== nativeHeading.trim())
                .join("\n"),
            )
            .filter((item) => item.trim())
        : page.body,
      layout: page.layout,
      theme: document.style,
      chart: page.chart &&
        chart && {
          type: page.chart.type,
          ...readPresentationChart(page.chart, chart),
        },
      metrics:
        focus?.kind === "metrics"
          ? focus.cells.map((cell) => readExpressionCell(cell, sources))
          : undefined,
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
