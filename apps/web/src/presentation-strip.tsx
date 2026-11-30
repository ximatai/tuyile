import { Fragment, useState, type ReactNode } from "react";
import { Button } from "@tuyile/ui";
import type { PresentationSlide } from "@tuyile/contracts";

export const pageDragType = "application/x-tuyile-presentation-node";

export function PresentationStrip({
  slides,
  active,
  busy,
  pick,
  pending,
  preview,
  onOpen,
  onDrop,
  onUndo,
  onCancel,
}: {
  slides: PresentationSlide[];
  active?: string;
  busy: boolean;
  pick?: string;
  pending: Set<string>;
  preview: (slide: PresentationSlide, page: number) => ReactNode;
  onOpen: (slide: PresentationSlide) => void;
  onDrop: (source: string, before?: string) => void;
  onUndo?: () => void;
  onCancel: () => void;
}) {
  const [hover, setHover] = useState<number>();
  function slot(index: number) {
    const before = slides[index]?.id;
    return (
      <button
        type="button"
        className={
          "presentation-insertion" +
          (hover === index || pick ? " available" : "")
        }
        aria-label={`插入为第 ${index + 1} 页`}
        disabled={busy}
        tabIndex={pick ? 0 : -1}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes(pageDragType)) {
            e.preventDefault();
            setHover(index);
          }
        }}
        onDragLeave={() => setHover(undefined)}
        onDrop={(e) => {
          e.preventDefault();
          setHover(undefined);
          const source = e.dataTransfer.getData(pageDragType);
          if (source) onDrop(source, before);
        }}
        onClick={() => {
          if (pick) onDrop(pick, before);
        }}
      >
        {pick || hover === index ? "+" : null}
      </button>
    );
  }
  return (
    <section className="presentation-strip" aria-label="整稿页序">
      <div className="presentation-actions">
        <strong>整稿页序</strong>
        <small>{slides.length} 页</small>
        {pick && <Button onClick={onCancel}>取消插入</Button>}
        <Button disabled={busy || !onUndo} onClick={onUndo}>
          撤销页序操作
        </Button>
      </div>
      <div className="presentation-film">
        {slides.map((slide, index) => (
          <Fragment key={slide.id}>
            {slot(index)}
            <button
              type="button"
              className="presentation-thumb"
              aria-current={active === slide.id ? "page" : undefined}
              disabled={busy}
              draggable={!busy}
              onDragStart={(e) => {
                e.dataTransfer.setData(pageDragType, slide.id);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragEnd={() => setHover(undefined)}
              onClick={() => onOpen(slide)}
            >
              {preview(slide, index + 1)}
              <span>
                {index + 1} · {slide.title}
              </span>
              {pending.has(slide.id) && <small>候选待审</small>}
            </button>
          </Fragment>
        ))}
        {slot(slides.length)}
      </div>
    </section>
  );
}
