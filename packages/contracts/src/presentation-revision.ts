import {
  retainSlideImage,
  mergePresentationRegions,
  type PresentationDocument,
  type PresentationDraft,
  type PresentationSlide,
} from "./presentation.js";

export function composePresentationRevision(
  document: PresentationDocument,
  proposal: PresentationDraft,
  scope: readonly string[] | undefined,
  preserveVisual: boolean,
  newId: (index: number) => string,
) {
  const selected = new Set(scope);
  const eligible = scope
    ? document.slides.filter((slide) => selected.has(slide.id))
    : document.slides;
  const originals = new Map(eligible.map((slide) => [slide.id, slide]));
  const reserved = new Set(
    proposal.slides.flatMap((slide) =>
      slide.originId ? [slide.originId] : [],
    ),
  );
  const used = new Set<string>();
  const replacements = proposal.slides.map(
    (candidate, index): PresentationSlide => {
      const { originId, ...content } = candidate;
      const fallback = eligible[index];
      const impliedId =
        originId ??
        (scope && fallback && !reserved.has(fallback.id)
          ? fallback.id
          : undefined);
      const original =
        impliedId && !used.has(impliedId)
          ? originals.get(impliedId)
          : undefined;
      if (original) used.add(original.id);
      if (content.nativeRegions && original?.fullPageSourceId)
        return {
          ...original,
          nativeRegions:
            mergePresentationRegions(
              original.nativeRegions,
              content.nativeRegions,
            ) ?? original.nativeRegions,
          sourceIds: [
            ...new Set([
              ...original.sourceIds,
              ...content.nativeRegions.flatMap((region) =>
                region.kind === "chart" ? [region.chart.sourceId] : [],
              ),
            ]),
          ],
        };
      const deliveryText = original?.deliveryText ?? content.deliveryText;
      const slide = {
        ...content,
        ...(deliveryText && {
          deliveryText,
          sourceIds: [
            ...new Set([...content.sourceIds, deliveryText.sourceId]),
          ],
        }),
        id: original?.id ?? newId(index),
        x: original?.x ?? 400 + (index % 4) * 320,
        y: original?.y ?? Math.floor(index / 4) * 240,
      };
      return preserveVisual && original && !slide.chart
        ? retainSlideImage(slide, original)
        : slide;
    },
  );
  let slot = 0;
  const slides = scope
    ? document.slides.flatMap((slide) => {
        if (!selected.has(slide.id)) return [slide];
        const index = slot++;
        if (slot === eligible.length) return replacements.slice(index);
        return replacements.slice(index, index + 1);
      })
    : replacements;
  return {
    ...document,
    ...(!scope && proposal.style && { style: proposal.style }),
    ...(!scope && { narrative: proposal.narrative }),
    slides,
  };
}
