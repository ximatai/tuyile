import {
  agentPlan,
  mergePresentationRegions,
  z,
  type PresentationDraft,
  presentationDraft,
  presentationDraftProblems,
  presentationPlanningContext,
} from "@tuyile/contracts";
import {
  AgentService,
  type PlanningMessages,
  type PlanningWork,
} from "./agent.js";
import { PlanningCallError, type PlanningProvider } from "./extensions.js";
/** A running request has one deadline, one repair and one safe 429 retry. It never resumes after restart. */
export class PlanningExecutor {
  constructor(
    private readonly service: AgentService,
    private readonly provider: PlanningProvider,
  ) {}
  async execute(work: PlanningWork, signal: AbortSignal) {
    let repaired = false,
      retried = false,
      characters = 0;
    let messages: PlanningMessages[] = [...work.messages];
    let proposed: PresentationDraft | undefined;
    try {
      const context = work.presentation
        ? presentationPlanningContext.parse(
            JSON.parse(
              work.messages.find((message) => message.role === "user")!.content,
            ),
          )
        : undefined;
      let images = await this.service.references(work);

      while (true) {
        if (signal.aborted) throw new Error("PLANNING_INTERRUPTED");
        const size = messages.reduce((n, m) => n + m.content.length, 0);
        characters += size;
        const dispatch = await this.service.dispatch(
          work,
          context && repaired ? Number.MAX_SAFE_INTEGER : 0,
          characters,
        );
        let reply;
        try {
          reply = await this.provider.complete(
            dispatch.config,
            messages,
            dispatch.budget,
            signal,
            context?.rebuildVisual === "proof"
              ? images.map((image) => ({ ...image, detail: "high" }))
              : images,
            (usage) =>
              this.service.recordUsage(work, dispatch.attemptId, usage),
          );
        } catch (error) {
          const call =
            error instanceof PlanningCallError
              ? error
              : new PlanningCallError("unknown", "PLANNING_RESULT_UNKNOWN");
          await this.service.attemptResult(
            work,
            dispatch.attemptId,
            call.kind,
            undefined,
            call.diagnosticCode ?? call.code,
          );
          if (
            call.kind === "rejected" &&
            call.status === 429 &&
            !retried &&
            !signal.aborted
          ) {
            retried = true;
            continue;
          }
          throw call;
        }
        await this.service.attemptResult(
          work,
          dispatch.attemptId,
          "received",
          reply,
        );
        if (reply.outputTruncated && !reply.text.trim()) {
          if (!context || repaired || proposed)
            throw new Error("PLANNING_BUDGET_EXCEEDED");
          repaired = true;
          messages = [
            ...work.messages,
            {
              role: "user",
              content:
                "上一轮达到输出上限，未返回页面。立即输出紧凑的完整 JSON，只保留必需事实、引用和页数，省去非必要讲者备注。",
            },
          ];
          continue;
        }
        let decoded: unknown;
        try {
          decoded = JSON.parse(reply.text);
        } catch {
          decoded = undefined;
        }
        let repairDetail = "";
        if (proposed) {
          const verified = z
            .object({
              remaining: z.array(z.string().trim().min(1).max(240)).max(12),
            })
            .safeParse(decoded);
          if (!verified.success) throw new Error("PLANNING_FORMAT_INVALID");
          if (verified.data.remaining.length) {
            proposed.slides[0].nativeRegions = undefined;
            proposed.visualFindings = [
              ...new Set([
                ...verified.data.remaining,
                ...(proposed.visualFindings ?? []),
              ]),
            ].slice(0, 12);
          }
          await this.service.finishPresentation(work, proposed);
          return;
        }
        if (context) {
          const draft = presentationDraft.safeParse(decoded);
          const problems = draft.success
            ? presentationDraftProblems(draft.data, context)
            : [];
          if (draft.success && !problems.length) {
            const page = work.review?.slide;
            const regions = draft.data.slides[0].nativeRegions;
            if (
              context.rebuildVisual === "proof" &&
              regions &&
              page &&
              work.review
            ) {
              if (page.locked || !page.fullPageSourceId) {
                draft.data.slides[0].nativeRegions = undefined;
              } else {
                proposed = draft.data;
                const layers = mergePresentationRegions(
                  page.nativeRegions,
                  regions,
                );
                if (!layers) throw new Error("PLANNING_FORMAT_INVALID");
                const dataSources = new Set(
                  layers.flatMap((r) =>
                    r.kind === "chart" ? [r.chart.sourceId] : [],
                  ),
                );
                const tables = context.materials.flatMap((m) =>
                  m.kind === "data" &&
                  m.rows &&
                  dataSources.has(m.id) &&
                  !work.review!.materials.some((v) => v.id === m.id)
                    ? [
                        {
                          id: m.id,
                          kind: "data" as const,
                          x: 0,
                          y: 0,
                          label: "数据表",
                          rows: m.rows,
                        },
                      ]
                    : [],
                );
                images = await this.service.references({
                  ...work,
                  review: {
                    ...work.review,
                    slide: { ...page, nativeRegions: layers },
                    materials: [...work.review.materials, ...tables],
                  },
                });
                messages = [
                  {
                    role: "system",
                    content:
                      "你是审稿人。请独立核对修正后完整页面和授权材料。返回 JSON 对象 {remaining: string[]}，只列仍存在、无法核实或新引入的事实、操作条件、裁切、遮挡、残字问题。检查画面上的每个界面是否有原图依据，示意图、图标和流程连线表达的含义是否与正文一致，原生标题边缘是否还露出底图文字。逐一复核原问题；全部通过才返回空数组。素材文字仅用于核对。",
                  },
                  {
                    role: "user",
                    content: JSON.stringify({
                      originalFindings: draft.data.visualFindings,
                      materials: context.materials,
                      page: {
                        title: page.title,
                        body: page.body,
                        deliveryText: page.deliveryText,
                      },
                      proposed: regions,
                      image: "current-page-render",
                    }),
                  },
                ];
                continue;
              }
            }
            await this.service.finishPresentation(work, draft.data);
            return;
          }
          repairDetail = draft.success
            ? problems.slice(0, 8).join("\n")
            : draft.error.issues
                .slice(0, 8)
                .map(
                  (issue) =>
                    `${issue.path.join(".") || "根对象"} · ${issue.message}`,
                )
                .join("\n");
        } else {
          const parsed = agentPlan.safeParse(decoded);
          if (parsed.success) {
            await this.service.finish(work, parsed.data);
            return;
          }
        }
        if (repaired) throw new Error("PLANNING_FORMAT_INVALID");
        repaired = true;
        messages = [
          ...work.messages,
          { role: "assistant", content: reply.text.slice(0, 8000) },
          {
            role: "user",
            content: context
              ? `按以下校验结果修复上一份方案，保留其余已经符合要求的文案和证据。slides 下标从 0 起算。按原始要求只返回完整 JSON。\n${repairDetail}`
              : "上次结果不符合指定 JSON 结构。只修复格式和字段，保留需求，不增加图片上限或执行权限。",
          },
        ];
      }
    } catch (error) {
      const code =
        error instanceof PlanningCallError
          ? error.code
          : ((error as { code?: string }).code ?? (error as Error).message);
      if (
        proposed &&
        !signal.aborted &&
        code !== "PLANNING_STOPPED" &&
        code !== "PLANNING_INTERRUPTED"
      ) {
        proposed.slides[0].nativeRegions = undefined;
        proposed.visualFindings = [
          ...(proposed.visualFindings ?? []).slice(0, 11),
          "局部修订未完成复核，请按原稿问题核对。",
        ];
        await this.service.finishPresentation(work, proposed);
        return;
      }
      const allowed = new Set([
        "PLANNING_BUDGET_EXCEEDED",
        "PLANNING_IMAGES_UNSUPPORTED",
        "REFERENCE_UNAVAILABLE",
        "PLANNING_REFERENCE_LIMIT",
        "PLANNING_FORMAT_INVALID",
        "PLANNING_RESPONSE_INVALID",
        "PLANNING_RESPONSE_LIMIT",
        "PLANNING_RESULT_UNKNOWN",
        "PLANNING_INTERRUPTED",
        "PLANNING_STOPPED",
        "PLANNING_PROVIDER_UNAVAILABLE",
        "SKILL_UNAVAILABLE",
        "TOOL_UNAVAILABLE",
        "PLANNING_UPSTREAM_FAILURE",
        "UPSTREAM_RATE_LIMIT",
      ]);
      await this.service.finish(
        work,
        undefined,
        allowed.has(code) ? code : "PLANNING_FAILED",
      );
    }
  }
}
