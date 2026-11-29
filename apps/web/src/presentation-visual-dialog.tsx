import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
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
  onCancel,
  onSubmit,
}: {
  csrfToken: string;
  materials: PresentationDocument["materials"];
  slide: PresentationSlide;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (input: VisualInput) => void;
}) {
  const usage = useQuery({
    queryKey: ["presentation-image-usage"],
    queryFn: ({ signal }) =>
      client(csrfToken)<ImageUsage>("/images/usage", undefined, signal),
  });
  const [overrides, setSettings] = useState<ImageSettings>();
  const [prompt, setPrompt] = useState(slide.visualPrompt ?? "");
  const [referenceIds, setReferenceIds] = useState<string[]>([]);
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
  const settings = overrides ?? defaults;
  const displayIssues = usage.data
    ? settingsDisplayIssues(
        usage.data,
        settings,
        settingsIssues(usage.data, settings, referenceIds.length),
      )
    : [];
  const imageChoices = materials
    .filter((item) => item.kind === "image")
    .filter((item) => item.role !== "header" && item.role !== "footer");
  const usable =
    usage.data &&
    settings.modelKey &&
    settings.format !== "svg" &&
    !displayIssues.length;
  return (
    <Modal
      title={`为「${slide.title}」生成配图`}
      open
      width={650}
      onCancel={onCancel}
      footer={
        <Button
          type="button"
          className="primary"
          loading={busy}
          disabled={!usable || !prompt.trim()}
          onClick={() => {
            if (!usable || settings.format === "svg") return;
            const option = usage.data.modelOptions?.find(
              (item) => item.id === settings.modelKey,
            );
            const { modelKey, format, ...parameters } = settings;
            onSubmit({
              ...parameters,
              slideId: slide.id,
              prompt: `用于横版演示文稿的独立配图，演示标题和正文由页面系统排版。\n${prompt.trim()}`,
              referenceIds,
              model: option?.modelId ?? modelKey,
              ...(option && { modelSelectionId: option.id }),
              format,
              count: 1,
            });
          }}
        >
          确认生成 1 张配图
        </Button>
      }
    >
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
        onChange={setSettings}
        count={false}
        disabled={busy}
        compact
      />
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
