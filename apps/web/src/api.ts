import type { ErrorResponse } from "@tuyile/contracts";
const messages: Record<string, string> = {
  SVG_INVALID_OR_UNSUPPORTED:
    "SVG 未通过静态格式或复杂度校验，未保存作品；已收到内容已丢弃，不会自动再次生成。",
  SVG_PREVIEW_FAILED:
    "SVG 本地预览处理失败，未保存作品；已收到内容已丢弃，不会自动再次生成。",
  SVG_RENDERER_BUSY: "SVG 本地处理繁忙，本次未保存作品，不会自动再次生成。",
  SVG_RASTER_REFERENCE_REQUIRED:
    "SVG 不能直接用于图片编辑，请先显式转换为 PNG 参考副本。",
  SVG_CONVERSION_PENDING:
    "同一 SVG 正在转换，请稍后重试找回副本；系统不会重复创建。",
  SVG_SOURCE_REQUIRED: "仅 SVG 原件可创建栅格参考副本。",
  DERIVATION_SOURCE_REQUIRED:
    "请让每条独立衍生步骤引用基准稿或本次衍生已完成的作品。",
  DERIVATION_CONTEXT_MISMATCH: "所选历史方案不属于本次衍生，请回到当前基准稿。",
  SVG_REVISION_SOURCE_REQUIRED: "请选择 SVG 矢量作品作为修订的原稿。",
  SVG_REVISION_FILE_REQUIRED: "请选择 SVG 文件。",
  SVG_REVISION_UNCHANGED: "所选文件与原稿相同，请选择精修后的 SVG。",
  SVG_REVISION_PENDING: "同一份修订稿正在导入，请稍后重试。",
  SVG_REVISION_LIMIT: "这份原稿已有 50 份修订，请先清理未使用的稿件。",
  DRAFT_VERSION_UNSUPPORTED: "草稿由更新版本创建，请升级应用后再打开。",
  DRAFT_CONFLICT: "草稿已在其他页面更新，当前输入已保留。",
  STYLE_CONFLICT: "风格已被修改，请重新打开后编辑。当前输入已保留。",
  STYLE_LIMIT: "最多保存 200 个风格，请先清理不再使用的风格。",
  TEXT_REFERENCE_CONFLICT:
    "画布已在其他操作中更新。请在画布中选择‘加载新版’，核对文案预览后再提交；当前创作需求已保留。",
  TEXT_REFERENCE_UNAVAILABLE:
    "引用文案已删除或内容为空，请补充内容或移除引用。",
  PROMPT_TOO_LONG:
    "需求、引用文案与风格合计不能超过 12000 字符，请精简后再提交。",
  PRESENTATION_SLIDE_LOCKED:
    "所选页面已锁定，解锁后才能让 Agent 修改或采用配图。",
  PRESENTATION_LAYERED_VISUAL: "此页已有独立图层，请用整页改图更新底图。",
  PRESENTATION_TEXTURE_REVIEW:
    "本页有待修复的纹理文字，请使用修复纹理底图，并核对原字已清除。",
  PRESENTATION_CANVAS_FULL: "画布最多保留 30 份独立页稿。",
  PRESENTATION_ALREADY_ADOPTED: "该方案已在另一处采用，请刷新查看。",
  PRESENTATION_PAGE_STALE:
    "标题、正文、数据或参考已更改。请为当前页面重新生成视觉稿。",
  PRESENTATION_PAGE_OUTPUT_ASPECT:
    "模型返回的结果与 16:9 比例不符，请重试或更换图片模型。",
  PRESENTATION_PAGE_ASPECT: "整页视觉稿需要 16:9 的输出尺寸。",
  PRESENTATION_RENDER_BUSY: "当前渲染与导出任务较多，请稍后重试。",
  PRESENTATION_EXPRESSION_VISUAL:
    "此页有可编辑的重点内容或图片证据，可先请 Agent 调整页面表达。",
  PRESENTATION_CHART_VISUAL: "此页使用可编辑图表。需要配图时请先调整该页内容。",
  PRESENTATION_VERSION_CURRENT: "当前版本不能从历史记录移除。",
  PRESENTATION_CONFLICT: "文稿已在其他操作中更新，当前修改仍保留。",
  PRESENTATION_VISUAL_STALE:
    "文稿已在配图提交后更新，请复核当前页面，再明确选择是否采用。",
  PRESENTATION_VISUAL_LIMIT: "画布素材或单页引用达到上限，请先整理素材。",
  PRESENTATION_VISUAL_UNAVAILABLE: "本次任务没有可采用的配图。",
  PRESENTATION_EMPTY: "文稿还没有可导出的页面。",
  PRESENTATION_EXPORT_LIMIT: "演示文稿图片超过导出容量，请减少图片后再试。",
  PRESENTATION_EXPORT_FAILED: "演示文稿导出失败，请检查图片可用性后重试。",
  PRESENTATION_DRAFT_UNAVAILABLE: "这次 Agent 任务尚未生成可采用的页面。",
  PRESENTATION_DRAFT_INVALID: "方案中的页面或素材引用无效，请检查后重新规划。",
  PROJECT_BUSY: "项目仍有活动或待核验任务，请等待处理完成后再删除。",
  EXPORT_LIMIT: "每批最多导出 5 张、合计 50 MiB，请分批导出。",
  PLANNING_IMAGES_UNSUPPORTED:
    "当前规划模型未声明支持参考图，请联系管理员配置视觉模型。",
  PLANNING_REFERENCE_LIMIT:
    "一次连续规划最多使用 4 张参考图，请新建规划或减少参考图。",
  PLANNING_QUOTA: "今日规划次数不足，请稍后再试。",
  PROMPT_TEMPLATE_CONFLICT: "提示词已被修改，请关闭编辑并刷新列表后重新编辑。",
  MODEL_SERVICE_CONFLICT: "服务已被修改，请刷新后重试。",
  MODEL_SERVICE_NAME_TAKEN: "已有同名服务，请使用其他名称。",
  MODEL_SERVICE_UNAVAILABLE: "服务已停用或撤销。",
  MODEL_POOL_CONFLICT: "模型池已被其他页面修改，请放弃草稿并重新加载后编辑。",
  MODEL_DIRECTORY_UNAVAILABLE:
    "无法获取模型列表，请检查服务地址和网络；现有配置已保留。",
  MODEL_DIRECTORY_REJECTED:
    "服务拒绝获取模型列表，请检查Key权限或手动登记模型。",
  MODEL_DIRECTORY_INVALID: "服务返回的模型列表不符合兼容协议；现有配置已保留。",
  MODEL_DIRECTORY_LIMIT: "服务模型列表超过读取上限，请缩小服务可见范围。",
  MODEL_NOT_DISCOVERED: "该模型还未登记到这个服务中。",
  PLANNING_MODEL_NOT_ALLOWED:
    "当前对话模型不可用或不在账号开放范围内，请重新选择。",
  MODEL_CATALOG_MANAGED: "该配置已由模型服务统一管理，请到模型池调整。",
  PLANNING_QUEUE_FULL: "规划排队已满，请稍后再试。",
  PLANNING_BUDGET_EXCEEDED: "规划超出本次输入或输出预算，请精简需求。",
  PLANNING_FORMAT_INVALID: "规划结果格式未能修复，请调整需求后重新规划。",
  PLANNING_RESPONSE_INVALID: "规划服务返回的内容无效，未启动图片生成。",
  PLANNING_RESPONSE_LIMIT: "规划服务返回的内容过大，未启动图片生成。",
  PLANNING_RESULT_UNKNOWN: "规划调用结果不明，本次规划已计用，未启动图片生成。",
  PLANNING_INTERRUPTED: "规划执行中断，未启动图片生成。",
  PLANNING_STOPPED: "规划已停止，未启动图片生成。",
  PLAN_NOT_EXECUTABLE: "这份计划需要继续澄清，暂不能执行。",
  PLAN_NOT_READY: "规划尚未完成，请等待结果。",
  PLANNING_PROVIDER_UNAVAILABLE: "绑定的规划服务已撤销，请重新规划。",

  EXTERNAL_UNDO_CONFLICT: "画布已更新，无法撤销这次外部编辑。",
  CANVAS_CONFLICT:
    "画布已在其他页面修改。本地内容已保留，请重新加载或另存副本。",
  PLAN_SELECTION_INVALID:
    "请检查所选步骤，为未执行的前置步骤选择已有作品，或一并选择生成该步骤。",
  MODEL_CAPABILITY_UNSUPPORTED:
    "此模型不支持当前尺寸、格式、质量或参考图，请调整参数。",
  TOOL_UNAVAILABLE: "所需工具已停用或撤销，不能提交新的创作。",
  TOOL_VERSION_UNAVAILABLE: "部署中没有所需工具版本，请联系管理员。",
  SKILL_VERSION_CONFLICT: "这个技能版本已存在，请使用新版本号。",
  SKILL_UNAVAILABLE: "这个技能版本不可用，请重新选择。",
  INVALID_MODEL_CAPABILITIES: "每个模型需有且仅有一份能力声明。",
  PLANNING_PROVIDER_NOT_CONFIGURED: "尚未配置可用规划服务。",
  SPEC_LIMIT: "图片规格超出当前限制，请调整尺寸、张数或质量。",
  MODEL_NOT_ALLOWED: "当前账号不能使用这个模型。",
  QUEUE_FULL: "排队已满，请稍后重试。",
  SUBMISSION_RATE: "提交过于频繁，请稍后重试。",
  IMAGE_QUOTA: "图片额度不足，整单未提交。",
  DEMO_SOURCE_INVALID:
    "示例来源须包含三张成功生成的图片，以及 A、B 到 C 的来源关系。",
  DEMO_TEMPLATE_UNAVAILABLE: "示例模板暂不可用，请稍后重试。",
  DEMO_INITIALIZATION_CONFLICT: "示例初始化状态已变化，请刷新后重试。",
  STORAGE_QUOTA: "存储空间不足，请先清理不再引用的图片。",
  PROVIDER_NOT_CONFIGURED: "尚未配置可用图片服务。",
  IDEMPOTENCY_CONFLICT: "同一提交标识对应了不同内容，请先核对历史任务。",
  REFERENCE_UNAVAILABLE: "参考图已不可用，请重新选择。",
  ASSET_REFERENCED: "图片仍被草稿、画布、任务、对话或收藏引用，请先解除引用。",
  INVALID_IMAGE: "图片格式、大小或解码检查未通过。",
  DISK_LOW: "服务器可用磁盘空间不足，暂停新任务。",
  API_KEY_REQUIRED: "请提供 Key，或显式选择沿用当前服务的 Key。",
  INVALID_PROVIDER_URL: "服务地址必须是 HTTPS 地址，且不含凭据、查询和片段。",
  FAKE_PROVIDER_DISABLED: "正式环境不允许测试模型。",
  RESOLUTION_CONFLICT: "此任务已按其他结果核验，请刷新后检查。",
  INVALID_RESOLUTION: "核验数量或任务状态不正确。",

  CANNOT_RESET_SELF: "不能重置自己的密码，请在账户菜单中修改密码。",
  PASSWORD_CHANGE_REQUIRED: "请先修改临时密码。",
  PASSWORD_UNCHANGED: "新密码不能与临时密码相同。",
  INVALID_CREDENTIALS: "账号或密码不正确，或账号暂不可用。",
  UNAUTHENTICATED: "登录已失效，请重新登录。",
  FORBIDDEN: "你没有执行此操作的权限。",
  INVALID_INPUT:
    "请检查输入内容；账号需为 3–64 位小写字母、数字或 . _ -，密码需为 12–128 个字符。",
  INVALID_LINK: "链接已失效、过期或已经使用，请联系管理员重新获取。",
  ALREADY_EXISTS: "这个账号已经存在。",
  CANNOT_DISABLE_SELF: "不能停用当前管理员账号。",
  ACCOUNT_DISABLED: "请先启用账号，再生成链接。",
  NOT_FOUND: "内容不存在或你无权访问。",
  RATE_LIMITED: "操作过于频繁，请在 15 分钟后重试。",
  INVALID_CSRF: "会话已改变，请刷新后重试。",
  EXTERNAL_AGENT_GRANT_CHANGED:
    "账号连接已在其他页面变更，请核对当前令牌后再操作。",
  EXTERNAL_AGENT_ACCOUNT_CONNECTION_REQUIRED:
    "请刷新页面，使用账号级 Codex 连接。",
  INVALID_ORIGIN: "访问来源不匹配，请使用配置的应用地址。",
};
export class ApiError extends Error {
  constructor(
    public code: string,
    public requestId = "",
  ) {
    super(messages[code] ?? "请求未完成，请稍后重试。");
  }
}
export function client(csrfToken = "") {
  return async function request<T>(
    path: string,
    data?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    let response: Response;
    const binary = data instanceof Blob;
    try {
      response = await fetch(`/api${path}`, {
        method: data === undefined ? "GET" : "POST",
        credentials: "same-origin",
        headers:
          data === undefined
            ? undefined
            : {
                "Content-Type": binary ? data.type : "application/json",
                "X-CSRF-Token": csrfToken,
              },
        body: binary
          ? data
          : data === undefined
            ? undefined
            : JSON.stringify(data),
        signal,
      });
    } catch (e) {
      if ((e as Error).name === "AbortError") throw e;
      throw new Error("无法连接服务，请检查网络后重试。");
    }
    if (!response.ok) {
      const body = (await response
        .json()
        .catch(() => null)) as ErrorResponse | null;
      if (body?.error.code === "PASSWORD_CHANGE_REQUIRED")
        location.assign("/change-password");
      if (
        body?.error.code === "UNAUTHENTICATED" &&
        location.pathname !== "/login" &&
        path !== "/auth/me"
      )
        window.dispatchEvent(new Event("tuyile-unauthenticated"));
      throw new ApiError(
        body?.error.code ?? "INTERNAL_ERROR",
        body?.error.requestId,
      );
    }
    return response.json() as Promise<T>;
  };
}

export const sessionTabId = crypto.randomUUID();
export function notifySessionChange() {
  if (typeof BroadcastChannel !== "undefined") {
    const channel = new BroadcastChannel("tuyile-session");
    channel.postMessage({ sender: sessionTabId });
    channel.close();
  }
}
