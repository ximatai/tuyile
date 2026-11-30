import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Alert, Button, Input, Modal, Select } from "@tuyile/ui";
import {
  presentationDocument,
  needsTextureRepair,
  type PresentationDocument,
  type PresentationSlide,
  type PresentationNativeRegion,
} from "@tuyile/contracts";

export function PresentationLayers({
  inspector,
  document,
  slide,
  preview,
  onApply,
  onCancel,
}: {
  inspector?: HTMLElement;
  document: PresentationDocument;
  slide: PresentationSlide;
  preview: (slide: PresentationSlide) => ReactNode;
  onApply: (regions: PresentationNativeRegion[]) => void;
  onCancel: () => void;
}) {
  const [local, setLocal] = useState(slide.nativeRegions!);
  const regions = inspector ? slide.nativeRegions! : local;
  function setRegions(
    next:
      | PresentationNativeRegion[]
      | ((current: PresentationNativeRegion[]) => PresentationNativeRegion[]),
  ) {
    const value = typeof next === "function" ? next(regions) : next;
    if (inspector) onApply(value);
    else setLocal(value);
  }
  const [index, select] = useState(0);
  const selected = Math.min(index, regions.length - 1);
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    x: number;
    y: number;
    box: PresentationNativeRegion["box"];
  } | null>(null);
  const region = regions[selected];
  const page = { ...slide, nativeRegions: regions };
  const valid = presentationDocument.safeParse({
    ...document,
    slides: document.slides.map((s) => (s.id === page.id ? page : s)),
  }).success;
  function update(value: PresentationNativeRegion) {
    setRegions(
      regions.map((item, index) => (index === selected ? value : item)),
    );
  }
  const stage = (
    <div ref={frame} style={{ position: "relative" }}>
      {preview(page)}
      {regions.map((item, i) => (
        <button
          type="button"
          key={i}
          aria-label={`移动图层 ${i + 1}`}
          style={{
            position: "absolute",
            left: item.box.x + "%",
            top: item.box.y + "%",
            width: item.box.w + "%",
            height: item.box.h + "%",
            background: "transparent",
            border: i === selected ? "2px solid #1677ff" : "1px dashed #68839f",
            cursor: "move",
            touchAction: "none",
          }}
          onPointerDown={(e) => {
            select(i);
            if (needsTextureRepair(item)) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, box: item.box };
          }}
          onPointerMove={(e) => {
            const start = drag.current,
              bounds = frame.current?.getBoundingClientRect();
            if (
              !start ||
              !bounds ||
              !e.currentTarget.hasPointerCapture(e.pointerId)
            )
              return;
            const position = (base: number, delta: number, max: number) =>
              Math.max(0, Math.min(max, Math.round((base + delta) * 10) / 10));
            const box = {
              ...start.box,
              x: position(
                start.box.x,
                ((e.clientX - start.x) * 100) / bounds.width,
                100 - start.box.w,
              ),
              y: position(
                start.box.y,
                ((e.clientY - start.y) * 100) / bounds.height,
                100 - start.box.h,
              ),
            };
            setRegions((current) =>
              current.map((r, index) =>
                index === i
                  ? {
                      ...r,
                      sourceBox: r.cleanBackground
                        ? undefined
                        : (r.sourceBox ?? start.box),
                      box,
                    }
                  : r,
              ),
            );
          }}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
        />
      ))}
    </div>
  );
  const properties = (
    <>
      <Select
        aria-label="选择图层"
        value={selected}
        onChange={select}
        options={regions.map((r, i) => ({
          value: i,
          label: r.kind === "text" ? r.text : "数据图表 " + (i + 1),
        }))}
      />
      {region.kind === "text" && (
        <label>
          图层文字
          <Input.TextArea
            disabled={needsTextureRepair(region)}
            value={region.text}
            maxLength={240}
            onChange={(e) => update({ ...region, text: e.target.value })}
          />
        </label>
      )}
      {region.kind === "chart" && (
        <Select
          aria-label="图表类型"
          value={region.chart.type}
          options={[
            { value: "bar", label: "柱状图" },
            { value: "line", label: "折线图" },
          ]}
          onChange={(type) =>
            update({
              ...region,
              chart: { ...region.chart, type },
              ...(type === "bar" &&
                region.appearance?.axis &&
                (region.appearance.axis.min > 0 ||
                  region.appearance.axis.max < 0) && {
                  appearance: { ...region.appearance, axis: undefined },
                }),
            })
          }
        />
      )}
      <div className="presentation-actions">
        {(["x", "y", "w", "h"] as const).map((key, i) => (
          <label key={key}>
            {["左边距", "上边距", "宽度", "高度"][i]}（%）
            <Input
              disabled={needsTextureRepair(region)}
              type="number"
              min={0}
              max={100}
              step="0.1"
              value={region.box[key]}
              onChange={(e) =>
                update({
                  ...region,
                  sourceBox: region.cleanBackground
                    ? undefined
                    : (region.sourceBox ?? region.box),
                  box: { ...region.box, [key]: Number(e.target.value) },
                })
              }
            />
          </label>
        ))}
      </div>
      {needsTextureRepair(region) && (
        <Alert
          type="info"
          title="请先修复纹理底图，核对旧字已清除后再移动或改字。"
        />
      )}
      {!valid && (
        <Alert
          type="warning"
          title="请检查文字、图表轴范围和图层边界，避开其他图层及受保护内容。"
        />
      )}
    </>
  );
  if (inspector)
    return (
      <>
        {stage}
        {createPortal(
          <div className="presentation-properties">{properties}</div>,
          inspector,
        )}
      </>
    );
  return (
    <Modal
      open
      width={940}
      title="编排本页图层"
      onCancel={onCancel}
      footer={
        <Button disabled={!valid} onClick={() => onApply(regions)}>
          应用图层修改
        </Button>
      }
    >
      {stage}
      {properties}
    </Modal>
  );
}
