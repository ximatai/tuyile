import { useRef, useState, type ReactNode, type PointerEvent } from "react";
import type { PresentationNativeRegion } from "@tuyile/contracts";
type Box = PresentationNativeRegion["box"];
type Point = { x: number; y: number };
function position(e: PointerEvent<HTMLDivElement>): Point {
  const r = e.currentTarget.getBoundingClientRect();
  const pct = (v: number) =>
    Math.max(0, Math.min(100, Math.round(v * 1000) / 10));
  return {
    x: pct((e.clientX - r.left) / r.width),
    y: pct((e.clientY - r.top) / r.height),
  };
}
function area(a: Point, b: Point): Box {
  const w = Math.max(4, Math.abs(b.x - a.x)),
    h = Math.max(4, Math.abs(b.y - a.y));
  const bound = (v: number, n: number) =>
    Math.round(Math.min(100 - n, Math.max(0, v)) * 10) / 10;
  return {
    x: bound(Math.min(a.x, b.x) - (Math.abs(a.x - b.x) < 4 ? 2 : 0), w),
    y: bound(Math.min(a.y, b.y) - (Math.abs(a.y - b.y) < 4 ? 2 : 0), h),
    w: Math.round(w * 10) / 10,
    h: Math.round(h * 10) / 10,
  };
}
export function PresentationSelection({
  children,
  box,
  onSelect,
  disabled,
}: {
  children: ReactNode;
  box?: Box;
  onSelect: (box: Box) => void;
  disabled: boolean;
}) {
  const start = useRef<Point | null>(null);
  const [drawing, draw] = useState<Box>();
  const shown = drawing ?? box;
  return (
    <div
      className="presentation-selection"
      aria-label="选择页面修改区域"
      onPointerDown={(e) => {
        if (disabled || e.button !== 0) return;
        start.current = position(e);
        e.currentTarget.setPointerCapture(e.pointerId);
        e.preventDefault();
      }}
      onPointerMove={(e) => {
        if (start.current) draw(area(start.current, position(e)));
      }}
      onPointerUp={(e) => {
        if (!start.current) return;
        const result = area(start.current, position(e));
        start.current = null;
        draw(undefined);
        onSelect(result);
      }}
      onLostPointerCapture={() => {
        start.current = null;
        draw(undefined);
      }}
    >
      {children}
      {shown && (
        <div
          className="presentation-mark"
          style={{
            left: shown.x + "%",
            top: shown.y + "%",
            width: shown.w + "%",
            height: shown.h + "%",
          }}
        />
      )}
    </div>
  );
}
