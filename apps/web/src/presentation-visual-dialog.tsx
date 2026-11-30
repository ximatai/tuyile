import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { needsTextureRepair } from "@tuyile/contracts";
import type {
  ImageUsage,
  PresentationDocument,
  PresentationImageInput,
  PresentationSlide,
} from "@tuyile/contracts";
import { Alert, Button, Checkbox, Input, Modal } from "@tuyile/ui";
import { client } from "./api";
import { ImageControls } from "./image-controls";
import {
  initialSettings,
  presentationImageSize,
  settingsDisplayIssues,
  settingsIssues,
  type ImageSettings,
} from "./image-settings";

type VisualInput = Omit<
  PresentationImageInput,
  "presentationId" | "revision" | "requestKey"
>;

export function PresentationVisualDialog({
  csrfToken,
  materials,
  slide,
  busy,
  fullPage = false,
  pageCount = 1,
  onCancel,
  onSubmit,
}: {
  csrfToken: string;
  materials: PresentationDocument["materials"];
  slide: PresentationSlide;
  busy: boolean;
  fullPage?: boolean;
  pageCount?: number;
  onCancel: () => void;
  onSubmit: (input: VisualInput) => void;
}) {
  const usage = useQuery({
    queryKey: ["presentation-image-usage"],
    queryFn: ({ signal }) =>
      client(csrfToken)<ImageUsage>("/images/usage", undefined, signal),
  });
  const [overrides, setSettings] = useState<ImageSettings>();
  const [prompt, setPrompt] = useState(
    fullPage
      ? pageCount === 1 && slide.nativeRegions?.some(needsTextureRepair)
        ? "仅清除待拆文字及残笔，重建字下纹理，与周围自然衔接，保留其余内容和位置。"
        : ""
      : (slide.visualPrompt ?? ""),
  );
  const previous =
    fullPage && pageCount === 1
      ? materials.find((item) => item.id === slide.fullPageSourceId)
      : undefined;
  const baseAsset = previous?.kind === "image" ? previous.assetId : undefined;
  const [referenceIds, setReferenceIds] = useState<string[]>(
    baseAsset ? [baseAsset] : [],
  );
  const defaults = usage.data
    ? initialSettings(usage.data)
    : {
        modelKey: "",
        width: 1024,
        height: 1024,
        quality: "medium" as const,
        format: "png" as const,
        count: 1,
      };
  const settings =
    overrides ??
    (fullPage && usage.data
      ? {
          ...defaults,
          ...presentationImageSize(usage.data, defaults.modelKey),
          count: 1,
        }
      : defaults);
  const landscape = settings.width * 9 === settings.height * 16;
  const issues = usage.data
    ? settingsIssues(usage.data, settings, referenceIds.length)
    : [];
  const displayIssues = settingsDisplayIssues(usage.data, settings, issues);
  const imageChoices = materials
    .filter((item) => item.kind === "image")
    .filter(
      (item) =>
        fullPage ||
        (item.role !== "header" &&
          item.role !== "footer" &&
          item.role !== "page-draft"),
    );
  const usable =
    usage.data &&
    settings.modelKey &&
    settings.format !== "svg" &&
    !issues.length;
  return (
    <Modal
      title={
        fullPage
          ? pageCount === 1
            ? `为「${slide.title}」生成整页视觉稿`
            : `生成 ${pageCount} 页视觉稿`
          : `为「${slide.title}」生成配图`
      }
      open
      width={650}
      onCancel={onCancel}
      footer={
        <Button
          type="button"
          className="primary"
          loading={busy}
          disabled={
            !usable ||
            (fullPage && !landscape) ||
            ((!fullPage || !!baseAsset) && !prompt.trim())
          }
          onClick={() => {
            if (!usable || settings.format === "svg") return;
            const option = usage.data.modelOptions?.find(
              (item) => item.id === settings.modelKey,
            );
            const { modelKey, format, ...parameters } = settings;
            onSubmit({
              ...parameters,
              slideId: slide.id,
              ...(fullPage && { visualKind: "full-page" as const }),
              prompt: fullPage
                ? prompt.trim() || "按此页内容制作适于投影的完整幻灯片。"
                : `用于横版演示文稿的独立配图，演示标题和正文由页面系统排版。\n${prompt.trim()}`,
              ...(baseAsset && { editBaseAssetId: baseAsset }),
              ...(baseAsset &&
                slide.nativeRegions?.some(needsTextureRepair) && {
                  repairTexture: true as const,
                }),
              referenceIds,
              model: option?.modelId ?? modelKey,
              ...(option && { modelSelectionId: option.id }),
              format,
              count: 1,
            });
          }}
        >
          {fullPage ? `确认生成 ${pageCount} 页视觉稿` : "确认生成 1 张配图"}
        </Button>
      }
    >
      {fullPage && (
        <p>
          {baseAsset && "已将当前页底图作为修改基准。"}
          模型会收到每页已保存的标题、正文、数据、证据及本次选中的参考图片。每页占用一次生图额度。
        </p>
      )}
      <label htmlFor="presentation-visual-prompt">画面需求</label>
      <Input.TextArea
        id="presentation-visual-prompt"
        rows={4}
        value={prompt}
        maxLength={2400}
        disabled={busy}
        placeholder="说明主体、构图、风格和需要留白的位置"
        onChange={(event) => setPrompt(event.target.value)}
      />
      {imageChoices.length > 0 && (
        <fieldset className="presentation-visual-references">
          <legend>随任务提交的参考图（最多 4 张）</legend>
          {imageChoices.map((item) => (
            <Checkbox
              key={item.id}
              checked={referenceIds.includes(item.assetId)}
              disabled={
                busy ||
                item.assetId === baseAsset ||
                (!referenceIds.includes(item.assetId) &&
                  referenceIds.length >= 4)
              }
              onChange={(event) =>
                setReferenceIds(
                  event.target.checked
                    ? [...referenceIds, item.assetId]
                    : referenceIds.filter(
                        (assetId) => assetId !== item.assetId,
                      ),
                )
              }
            >
              {item.label}
            </Checkbox>
          ))}
        </fieldset>
      )}
      <ImageControls
        value={settings}
        usage={usage.data}
        onChange={(next) =>
          setSettings(
            fullPage && usage.data && next.modelKey !== settings.modelKey
              ? { ...next, ...presentationImageSize(usage.data, next.modelKey) }
              : next,
          )
        }
        count={false}
        disabled={busy}
        compact
      />
      {fullPage && !landscape && (
        <Alert
          type="info"
          title="整页视觉稿需要 16:9 尺寸，请选择支持该比例的模型和规格。"
        />
      )}
      {usage.error && <Alert type="error" title={usage.error.message} />}
      {settings.format === "svg" && (
        <Alert type="info" title="演示配图请选择 PNG、JPEG 或 WebP 格式。" />
      )}
      {displayIssues.length > 0 && (
        <Alert type="info" title={displayIssues.join(" ")} />
      )}
    </Modal>
  );
}
