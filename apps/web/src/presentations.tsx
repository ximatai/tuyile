import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Background,
  Controls,
  ReactFlow,
  type Edge,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Alert,
  Button,
  Checkbox,
  Empty,
  Form,
  Input,
  Modal,
  Select,
  Table,
  Upload,
  useConfirm,
} from "@tuyile/ui";
import {
  layoutPresentationSlide,
  presentationDocument,
  layersOnNewBackground,
  needsTextureRepair,
  presentationSize,
  presentationImageRoles,
  presentationStyles,
  composePresentationRevision,
  presentationPreflight,
  presentationRenderIssueLabels,
  type PresentationRenderReport,
  describeSlideEvidence,
  hasProtectedPresentationVisual,
  hasDeliveryEvidence,
  usesOriginalProjection,
  repeatedPresentationValues,
  slideEvidence,
  presentationChartDrawing,
  type PresentationVersionSummary,
  type ImageTask,
  type PresentationImageInput,
  type PresentationDocument,
  type PresentationJob,
  type PresentationSlide,
  type PresentationNativeRegion,
  type PresentationSnapshot,
  type PresentationSummary,
} from "@tuyile/contracts";
import { ApiError, client } from "./api";
import { CodexAccountDialog } from "./codex-connection";
import { useSessionState } from "./session-state";
import { PresentationLayers } from "./presentation-layers";
import { PresentationDataDialog } from "./presentation-data-dialog";
import { PresentationVisualDialog } from "./presentation-visual-dialog";
import { PresentationSelection } from "./presentation-selection";
import { PresentationStrip, pageDragType } from "./presentation-strip";
import "./presentations.css";

const instructionLimit = 4000;
const imageUrl = (id: string) => `/api/images/assets/${id}/preview`;
const roleLabels = {
  content: "内容配图",
  "cover-reference": "封面参考",
  "page-reference": "内页参考",
  header: "内页页眉",
  footer: "内页页脚",
  "page-draft": "整页视觉稿",
};
const styleLabels = { engineering: "工程蓝", warm: "暖棕", forest: "森林绿" };
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "请求未完成。";

export function PresentationsPage({ csrfToken }: { csrfToken: string }) {
  const api = useMemo(() => client(csrfToken), [csrfToken]);
  const navigate = useNavigate();
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const list = useQuery({
    queryKey: ["presentations", offset],
    queryFn: ({ signal }) =>
      api<{ presentations: PresentationSummary[]; hasMore: boolean }>(
        `/presentations?offset=${offset}`,
        undefined,
        signal,
      ),
  });
  return (
    <section className="presentation-list">
      <h1>演示文稿</h1>
      <Form
        layout="inline"
        onFinish={async ({ name }) => {
          if (busy) return;
          setBusy(true);
          setError("");
          try {
            const created = await api<PresentationSnapshot>("/presentations", {
              name,
            });
            navigate(`/presentations/${created.id}`);
          } catch (e) {
            setError(errorText(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Form.Item
          name="name"
          rules={[
            { required: true, whitespace: true, message: "请输入文稿名称" },
          ]}
        >
          <Input placeholder="文稿名称" aria-label="文稿名称" maxLength={80} />
        </Form.Item>
        <Button className="primary" type="submit" loading={busy}>
          新建演示文稿
        </Button>
      </Form>
      {(error || list.error) && (
        <Alert type="error" title={error || errorText(list.error)} />
      )}
      {list.isPending && <p role="status">正在读取演示文稿</p>}
      {list.data?.presentations.length === 0 && (
        <Empty description="暂无演示文稿" />
      )}
      <ul>
        {list.data?.presentations.map((item) => (
          <li key={item.id}>
            <Link to={`/presentations/${item.id}`}>{item.name}</Link>
            <time dateTime={item.updatedAt}>
              {new Date(item.updatedAt).toLocaleString("zh-CN")}
            </time>
          </li>
        ))}
      </ul>
      <div className="presentation-actions">
        {offset > 0 && (
          <Button onClick={() => setOffset(offset - 50)}>上一页</Button>
        )}
        {list.data?.hasMore && (
          <Button onClick={() => setOffset(offset + 50)}>下一页</Button>
        )}
      </div>
    </section>
  );
}

function SlidePreview({
  slide,
  page,
  materials,
  style,
}: {
  slide: PresentationSlide;
  page: number;
  materials: PresentationDocument["materials"];
  style?: PresentationDocument["style"];
}) {
  const { background, elements } = layoutPresentationSlide(slide, page, {
    materials,
    style,
  });
  return (
    <div
      className="presentation-slide-preview"
      style={{ backgroundColor: "#" + background }}
    >
      {elements.map((element, index) => {
        const { x, y, w, h } = element.box;
        const style = {
          left: `${(x / presentationSize.width) * 100}%`,
          top: `${(y / presentationSize.height) * 100}%`,
          width: `${(w / presentationSize.width) * 100}%`,
          height: `${(h / presentationSize.height) * 100}%`,
        };
        if (element.kind === "fill")
          return (
            <div
              key={index}
              style={{ ...style, backgroundColor: "#" + element.color }}
            />
          );
        if (element.kind === "text")
          return (
            <div
              key={index}
              style={{
                ...style,
                color: "#" + element.color,
                fontWeight: element.bold ? 700 : 400,
                textAlign: element.align,
                fontSize: `${(element.fontSize / 72 / presentationSize.width) * 100}cqw`,
              }}
            >
              {element.text}
            </div>
          );
        if (element.kind === "chart") {
          const width = Math.round(w * 72);
          const height = Math.round(h * 72);
          const drawing = presentationChartDrawing(
            element.data,
            element.type,
            width,
            height,
            element.appearance,
          );
          const axis = drawing.axis;
          return (
            <svg
              key={index}
              style={style}
              viewBox={`0 0 ${width} ${height}`}
              role="img"
              aria-label={element.data.series
                .map((entry) => entry.name)
                .join("、")}
            >
              <line
                x1={axis.x1}
                x2={axis.x2}
                y1={axis.y}
                y2={axis.y}
                stroke="#637F9B"
              />
              {drawing.bars.map((bar, i) => (
                <rect
                  key={i}
                  x={bar.x}
                  y={bar.y}
                  width={bar.width}
                  height={bar.height}
                  fill={`#${bar.color}`}
                />
              ))}
              {drawing.lines.map((line) => (
                <polyline
                  key={line.color}
                  points={line.points.map((point) => point.join(",")).join(" ")}
                  fill="none"
                  stroke={`#${line.color}`}
                  strokeWidth={drawing.lineWidth}
                />
              ))}
              {drawing.legend.map((item, i) => (
                <g key={i}>
                  <rect
                    x={item.x}
                    y={item.y - 7}
                    width={7}
                    height={7}
                    fill={"#" + item.color}
                  />
                  <text
                    x={item.x + 10}
                    y={item.y}
                    fontSize={9}
                    textLength={item.textWidth}
                    lengthAdjust="spacingAndGlyphs"
                  >
                    {item.name}
                  </text>
                </g>
              ))}
              {drawing.ticks.map((item) => (
                <text
                  key={item.y}
                  x={item.x}
                  y={item.y}
                  textAnchor="end"
                  dominantBaseline="middle"
                  fontSize={9}
                  fill="#1F3852"
                >
                  {item.label}
                </text>
              ))}
              {[...drawing.labels, ...drawing.pointLabels].map((item) => (
                <text
                  key={`${item.x}-${item.y}-${item.label}`}
                  x={item.x}
                  y={item.y}
                  textAnchor="middle"
                  fontSize={10}
                  fill="#1F3852"
                >
                  {item.label}
                </text>
              ))}
            </svg>
          );
        }
        const material = materials.find((item) => item.id === element.sourceId);
        return material?.kind === "image" ? (
          <img
            key={index}
            style={style}
            src={imageUrl(material.assetId)}
            alt={material.label}
            draggable={false}
          />
        ) : null;
      })}
    </div>
  );
}

export function PresentationWorkspace({ csrfToken }: { csrfToken: string }) {
  const { presentationId } = useParams();
  return (
    <Workspace
      key={presentationId}
      id={presentationId!}
      csrfToken={csrfToken}
    />
  );
}
function Workspace({ id, csrfToken }: { id: string; csrfToken: string }) {
  const api = useMemo(() => client(csrfToken), [csrfToken]);
  const state = useSessionState();
  const navigate = useNavigate();
  const endpoint = `/presentations/${id}`;
  const load = useQuery({
    queryKey: ["presentation", id],
    queryFn: ({ signal }) =>
      api<PresentationSnapshot>(endpoint, undefined, signal),
    staleTime: Infinity,
    refetchOnMount: "always",
  });
  const jobs = useQuery({
    queryKey: ["presentation-jobs", id, load.data?.revision],
    queryFn: ({ signal }) =>
      api<{ jobs: PresentationJob[] }>(`${endpoint}/jobs`, undefined, signal),
    refetchInterval: (query) =>
      query.state.data?.jobs.some((job) =>
        ["queued", "running"].includes(job.state),
      )
        ? 900
        : false,
  });
  const visuals = useQuery({
    queryKey: ["presentation-visuals", id],
    queryFn: ({ signal }) =>
      api<{ tasks: ImageTask[] }>(`${endpoint}/visuals`, undefined, signal),
    refetchInterval: (query) =>
      query.state.data?.tasks.some((task) =>
        ["queued", "running"].includes(task.state),
      )
        ? 900
        : false,
  });
  const [visual, setVisual] = useState<{
    pages: PresentationSlide[];
    fullPage?: boolean;
  }>();
  const [vision, setVision] = useState(false);
  const [reviewSlide, setReviewSlide] = useState(false);
  const [preserveVisual, setPreserveVisual] = useState(true);
  const visualRetry = useRef(new Map<string, string>());
  const [draft, setDraft] = useState<{
    document: PresentationDocument;
    revision: number;
  }>();
  const [conflict, setConflict] = useState(false);
  const [copyToOpen, setCopyToOpen] = useState<string>();
  const [instruction, setInstruction] = useState("");
  const [target, setTarget] = useState<string>();
  const [rebuildTarget, setRebuildTarget] = useState<{
    slideId: string;
    mode: "page" | "regions" | "check";
    priorSources: string[] | null;
  }>();
  const [range, setRange] = useState<string[]>([]);
  const [showCodex, setShowCodex] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const proofAdmission = useRef<AbortController | null>(null);
  const [proofWaiting, setProofWaiting] = useState(false);
  const [showPreflight, setShowPreflight] = useState(false);
  const [renderReport, setRenderReport] = useState<PresentationRenderReport>();
  const [renderError, setRenderError] = useState("");
  const [renderRepair, setRenderRepair] = useState<{
    slideId: string;
    revision: number;
    priorSources: string[] | null;
  }>();
  const [dataDialog, setDataDialog] = useState(false);
  const [dataSourceId, setDataSourceId] = useState<string>();
  const [version, setVersion] = useState<number>();
  const history = useQuery({
    enabled: showHistory,
    queryKey: ["presentation-versions", id],
    queryFn: ({ signal }) =>
      api<{ versions: PresentationVersionSummary[] }>(
        `${endpoint}/versions`,
        undefined,
        signal,
      ),
  });
  const versionData = useQuery({
    enabled: showHistory && version !== undefined,
    queryKey: ["presentation-version", id, version],
    queryFn: ({ signal }) =>
      api<{ document: PresentationDocument }>(
        `${endpoint}/versions/${version}`,
        undefined,
        signal,
      ),
  });
  const [sources, setSources] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [exportFormat, setExportFormat] = useState<"pptx" | "pdf" | "images">(
    "pptx",
  );
  const [focusPage, setFocusPage] = useState<string>();
  const [inspector, setInspector] = useState<HTMLDivElement | null>(null);
  const [markedBox, setMarked] = useState<PresentationNativeRegion["box"]>();
  const [markedBase, setMarkedBase] = useState<string>();
  const currentBase = (draft?.document ?? load.data?.document)?.slides.find(
    (s) => s.id === focusPage,
  )?.fullPageSourceId;
  const marked =
    markedBase && markedBase === currentBase ? markedBox : undefined;
  const [pinned, setPinned] = useState<PresentationSnapshot>();
  type AgentControls = {
    instruction: string;
    marked: typeof marked;
    target: typeof target;
    range: typeof range;
    vision: boolean;
    sources: typeof sources;
    reviewSlide: boolean;
    preserveVisual: boolean;
    rebuildTarget: typeof rebuildTarget;
    renderRepair: typeof renderRepair;
    base?: string;
  };
  const focusDrafts = useRef(new Map<string, AgentControls>());
  const [insertion, setInsertion] = useState<string>();
  const [orderHistory, setOrderHistory] = useState<
    {
      before: PresentationSlide[];
      after: PresentationSlide[];
      beforeCanvas: PresentationSlide[];
      afterCanvas: PresentationSlide[];
    }[]
  >([]);
  const orderUndo = orderHistory.at(-1);
  const [layerEditor, setLayerEditor] = useState(false);
  const [materialDialog, setMaterialDialog] = useState(false);
  const [candidate, setCandidate] = useState<PresentationJob>();
  const [active, setActive] = useState<string>();
  const retry = useRef<{ fingerprint: string; requestKey: string }>(null);
  const confirm = useConfirm();
  const document = draft?.document ?? load.data?.document;
  const change = (document: PresentationDocument) =>
    setDraft((current) => ({
      document,
      revision: current?.revision ?? load.data!.revision,
    }));
  const lifetime = useRef<AbortController>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, [id]);
  const run = async (action: () => Promise<void>) => {
    if (inFlight.current) return;
    const signal = lifetime.current!.signal;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      if (!signal.aborted) {
        setError(errorText(err));
        if (err instanceof ApiError && err.code === "PRESENTATION_CONFLICT")
          setConflict(true);
      }
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setBusy(false);
    }
  };
  const unconfirmedSave = useRef<typeof draft>(undefined);
  const autoAttempt = useRef<typeof draft>(undefined);
  const save = useCallback(
    async (snapshot = draft) => {
      const current = load.data;
      if (!current) throw new Error("文稿尚未加载。");
      if (!snapshot) return current;
      const send = async (payload: NonNullable<typeof draft>) => {
        try {
          const result = await api<PresentationSnapshot>(
            endpoint,
            payload,
            lifetime.current!.signal,
          );
          unconfirmedSave.current = undefined;
          return result;
        } catch (err) {
          if (!(err instanceof ApiError)) unconfirmedSave.current = payload;
          throw err;
        }
      };
      const unknown = unconfirmedSave.current;
      const prior = unknown && (await send(unknown));
      let saved = prior;
      if (!prior || unknown?.document !== snapshot.document) {
        if (prior) state.queries.setQueryData(["presentation", id], prior);
        try {
          saved = await send(
            prior ? { ...snapshot, revision: prior.revision } : snapshot,
          );
        } catch (error) {
          if (prior)
            setDraft((latest) => {
              if (!latest) return latest;
              const rebased = { ...latest, revision: prior.revision };
              autoAttempt.current = rebased;
              return rebased;
            });
          throw error;
        }
      }
      state.queries.setQueryData(["presentation", id], saved!);
      setDraft((latest) =>
        latest && latest !== snapshot
          ? { ...latest, revision: saved!.revision }
          : undefined,
      );
      setConflict(false);
      return saved!;
    },
    [api, draft, endpoint, id, load.data, state],
  );
  useEffect(() => {
    if (
      !focusPage ||
      !draft ||
      busy ||
      conflict ||
      draft === autoAttempt.current
    )
      return;
    const timer = window.setTimeout(() => {
      if (
        inFlight.current ||
        !presentationDocument.safeParse(draft.document).success
      )
        return;
      autoAttempt.current = draft;
      void run(async () => {
        await save(draft);
      });
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [focusPage, draft, busy, conflict, save]);
  useEffect(
    () =>
      state.registerNavigationGuard({
        isDirty: () => !!draft || inFlight.current,
        canLeave: async () => {
          if (inFlight.current) return false;
          try {
            await save();
            return true;
          } catch (err) {
            setError(errorText(err));
            if (err instanceof ApiError && err.code === "PRESENTATION_CONFLICT")
              setConflict(true);
            return false;
          }
        },
      }),
    [draft, save, state],
  );
  useEffect(() => {
    if (!draft) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [draft]);
  useEffect(() => {
    if (copyToOpen && !draft && !busy) navigate(`/presentations/${copyToOpen}`);
  }, [copyToOpen, draft, busy, navigate]);
  if (!document || !load.data)
    return load.error ? (
      <Alert type="error" title={errorText(load.error)} />
    ) : (
      <p role="status">正在读取文稿</p>
    );
  const selectedSources =
    sources?.filter((id) =>
      document.materials.some((material) => material.id === id),
    ) ??
    document.materials
      .filter((item) => item.kind !== "image" || item.role !== "page-draft")
      .map((material) => material.id);
  const activeSlide = document.slides.find((slide) => slide.id === active);
  const unrenderedPages = document.slides.filter(
    (slide) =>
      !slide.locked &&
      !slide.fullPageSourceId &&
      !usesOriginalProjection(slide) &&
      !visuals.data?.tasks.some(
        (task) =>
          task.presentation?.slideId === slide.id &&
          task.presentation.visualKind === "full-page" &&
          (["queued", "running"].includes(task.state) ||
            (task.state === "succeeded" &&
              task.presentation.appliedRevision === null &&
              task.outputs.some((output) => !output.deleted))),
      ),
  );
  const canvasPages = document.canvasPages ?? [];
  const allPages = [...document.slides, ...canvasPages];
  function persistOrder(
    slides: PresentationSlide[],
    undo = false,
    canvas = canvasPages,
  ) {
    void run(async () => {
      const snapshot = {
        document: presentationDocument.parse({
          ...document!,
          slides,
          canvasPages: canvas,
        }),
        revision: draft?.revision ?? load.data!.revision,
      };
      setOrderHistory((history) =>
        undo
          ? history.slice(0, -1)
          : [
              ...history.slice(-19),
              {
                before: document!.slides,
                after: snapshot.document.slides,
                beforeCanvas: canvasPages,
                afterCanvas: snapshot.document.canvasPages ?? [],
              },
            ],
      );
      setInsertion(undefined);
      setDraft(snapshot);
      await save(snapshot);
      if (active && !slides.some((s) => s.id === active)) {
        setFocusPage(undefined);
        setActive(undefined);
      }
      if (
        target &&
        target !== "canvas" &&
        !slides.some((s) => s.id === target)
      ) {
        setTarget(undefined);
        setInstruction("");
        setRebuildTarget(undefined);
        setRenderRepair(undefined);
        setReviewSlide(false);
        setMarked(undefined);
      }
      setRange((ids) => ids.filter((id) => slides.some((s) => s.id === id)));
    });
  }
  const looseImages = document.materials.filter(
    (m) =>
      m.kind === "image" &&
      m.role === "page-draft" &&
      !allPages.some((page) => page.fullPageSourceId === m.id),
  );
  function dropPage(source: string, before?: string) {
    if (!document || busy || source === before) return;
    const staged = canvasPages.find((p) => p.id === source);
    const loose = looseImages.find((m) => m.id === source);
    const page =
      staged ??
      document.slides.find((p) => p.id === source) ??
      (loose
        ? {
            id: crypto.randomUUID(),
            title: loose.label.slice(0, 100),
            layout: "text" as const,
            body: [],
            sourceIds: [],
            fullPageSourceId: loose.id,
            x: loose.x,
            y: Math.max(-100000, loose.y - 224),
          }
        : undefined);
    if (!page || ((staged || loose) && document.slides.length >= 30)) return;
    const slides = document.slides.filter((s) => s.id !== source);
    const index = before
      ? slides.findIndex((s) => s.id === before)
      : slides.length;
    if (index < 0) return;
    slides.splice(index, 0, page);
    if (slides.every((s, i) => document.slides[i]?.id === s.id)) return;
    persistOrder(
      slides,
      false,
      staged ? canvasPages.filter((p) => p.id !== source) : canvasPages,
    );
  }
  const nodes: Node[] = [
    ...document.materials
      .filter((m) => m.kind !== "image" || m.role !== "page-draft")
      .map((material) => ({
        id: material.id,
        position: { x: material.x, y: material.y },
        style: { width: 240 },
        data: {
          label: (
            <div className="presentation-material">
              <strong>{material.label}</strong>
              {material.kind === "image" ? (
                <img
                  src={imageUrl(material.assetId)}
                  alt=""
                  draggable={false}
                />
              ) : material.kind === "text" ? (
                <p>{material.text}</p>
              ) : (
                <p>
                  {material.rows.length - 1} 行 · {material.rows[0].join("、")}
                </p>
              )}
            </div>
          ),
        },
      })),
    ...canvasPages.map((page) => ({
      id: page.id,
      position: { x: page.x, y: page.y },
      style: { width: 288 },
      data: {
        label: (
          <div className="presentation-canvas-page">
            <strong>{page.title}</strong>
            <SlidePreview
              slide={page}
              page={1}
              materials={document.materials}
              style={document.style}
            />
            <div className="presentation-actions nodrag">
              <Button
                disabled={busy}
                onClick={() => setVisual({ pages: [page], fullPage: true })}
              >
                {page.fullPageSourceId
                  ? "改图"
                  : usesOriginalProjection(page)
                    ? "改为整页视觉稿"
                    : "生成视觉稿"}
              </Button>
              <Button
                disabled={busy || document.slides.length >= 30}
                draggable={!busy}
                onDragStart={(e) => {
                  e.dataTransfer.setData(pageDragType, page.id);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onClick={() => setInsertion(page.id)}
              >
                加入整稿…
              </Button>
              <Button
                disabled={busy}
                onClick={async () => {
                  if (await confirm(`移除画布页面稿「${page.title}」？`))
                    change({
                      ...document,
                      canvasPages: canvasPages.filter((s) => s.id !== page.id),
                    });
                }}
              >
                移除
              </Button>
            </div>
          </div>
        ),
      },
    })),
    ...document.slides.map((slide, index) => ({
      id: slide.id,
      selected: active === slide.id || range.includes(slide.id),
      position: { x: slide.x, y: slide.y },
      style: { width: 288 },
      data: {
        label: (
          <div className="presentation-page-node">
            <span>
              {index + 1} · {slide.title}
            </span>
            <SlidePreview
              slide={slide}
              page={index + 1}
              materials={document.materials}
              style={document.style}
            />
          </div>
        ),
      },
    })),
  ];
  const edges: Edge[] =
    allPages
      .find((s) => s.id === active)
      ?.sourceIds.map((source) => ({
        id: `${source}-${active}`,
        source,
        target: active!,
        selectable: false,
        style: { stroke: "#5788af", strokeWidth: 1.6 },
      })) ?? [];
  const movePage = (slideId: string, delta: number) => {
    const index = document.slides.findIndex((slide) => slide.id === slideId);
    const slides = [...document.slides];
    if (index < 0 || index + delta < 0 || index + delta >= slides.length)
      return;
    [slides[index], slides[index + delta]] = [
      slides[index + delta],
      slides[index],
    ];
    persistOrder(slides);
  };
  const addMaterial = (
    value:
      | Omit<
          Extract<PresentationDocument["materials"][number], { kind: "text" }>,
          "id" | "x" | "y"
        >
      | Omit<
          Extract<PresentationDocument["materials"][number], { kind: "image" }>,
          "id" | "x" | "y"
        >
      | Omit<
          Extract<PresentationDocument["materials"][number], { kind: "data" }>,
          "id" | "x" | "y"
        >,
  ) => {
    change({
      ...document,
      materials: [
        ...document.materials,
        {
          ...value,
          id: crypto.randomUUID(),
          x: 32,
          y: 32 + document.materials.length * 160,
        },
      ],
    });
  };
  const prepareRebuild = (
    slide: PresentationSlide,
    mode: "page" | "regions" | "check",
    selectedSources = slide.sourceIds,
  ) => {
    if (mode !== "regions") setMarked(undefined);
    const priorSources =
      rebuildTarget?.priorSources ??
      (renderRepair ? renderRepair.priorSources : sources);
    setRenderRepair(undefined);
    setRange([]);
    setTarget(slide.id);
    setRebuildTarget({ slideId: slide.id, mode, priorSources });
    setReviewSlide(true);
    setPreserveVisual(false);
    setVision(false);
    setSources(selectedSources);
    setInstruction(
      mode === "check"
        ? "核对视觉稿中的文字、数字、单位、图表和引用素材。"
        : mode === "page"
          ? "参考整页视觉稿，把本页重建为可编辑页面，保留事实、数据及使用的原始素材。"
          : "",
    );
    window.document.getElementById("presentation-instruction")?.focus();
  };
  const focused =
    activeSlide && activeSlide.id === focusPage ? activeSlide : undefined;
  function openFocus(slide?: PresentationSlide) {
    if (slide?.id === focused?.id && focused) return;
    void run(async () => {
      await save();
      focusDrafts.current.set(focused?.id ?? "board", {
        instruction,
        marked,
        target,
        range,
        vision,
        sources,
        reviewSlide,
        preserveVisual,
        rebuildTarget,
        renderRepair,
        base: focused?.fullPageSourceId,
      });
      const prior = focusDrafts.current.get(slide?.id ?? "board");
      const sameBase = prior?.base === slide?.fullPageSourceId;
      setFocusPage(slide?.id);
      setActive(slide?.id ?? focused?.id);
      setTarget(slide?.id ?? prior?.target);
      setRange(slide ? [] : (prior?.range ?? []));
      setRebuildTarget(sameBase ? prior?.rebuildTarget : undefined);
      setRenderRepair(prior?.renderRepair);
      setReviewSlide(prior?.reviewSlide ?? false);
      setPreserveVisual(prior?.preserveVisual ?? true);
      setMarkedBase(slide?.fullPageSourceId);
      setMarked(sameBase ? prior?.marked : undefined);
      setSources(prior ? prior.sources : (slide?.sourceIds ?? null));
      setVision(prior?.vision ?? false);
      setInstruction(prior?.instruction ?? "");
    });
  }
  const drawPreview = (slide: PresentationSlide) => (
    <SlidePreview
      slide={slide}
      page={document.slides.findIndex((s) => s.id === slide.id) + 1}
      materials={document.materials}
      style={document.style}
    />
  );
  const warnings = presentationPreflight(document);
  const currentReport =
    !draft && renderReport?.revision === load.data.revision
      ? renderReport
      : undefined;
  const renderRepairProblem = renderRepair
    ? target !== renderRepair.slideId || range.length > 0 || !reviewSlide
      ? "渲染返工只适用于报告中的页面。请恢复原范围，或取消本次返工。"
      : draft || renderRepair.revision !== load.data.revision
        ? "文稿版本有变化，请重新检查渲染再提交返工。"
        : undefined
    : undefined;
  const renderProblems = currentReport?.pages.filter(
    (page) => page.status === "unavailable" || page.issues.length,
  );
  const dataSource = document.materials.find(
    (item) => item.id === dataSourceId && item.kind === "data",
  );
  const download = (
    format: "pptx" | "pdf" | "images",
    version?: PresentationSnapshot,
  ) =>
    void run(async () => {
      const saved = version ?? (await save());
      const response = await fetch(
        `/api${endpoint}/${format}?revision=${saved.revision}`,
        {
          signal: lifetime.current!.signal,
          credentials: "same-origin",
        },
      );
      if (!response.ok) {
        const code = (await response.json()).error.code;
        if (version && code === "PRESENTATION_CONFLICT") {
          setPinned(undefined);
          await load.refetch();
          throw new Error("文稿已有新版，请重新预览后导出。");
        }
        throw new ApiError(code);
      }
      const url = URL.createObjectURL(await response.blob());
      const anchor = window.document.createElement("a");
      anchor.href = url;
      anchor.download = `${load.data!.name}.${format === "images" ? "zip" : format}`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  const candidateScope =
    candidate?.scope ?? (candidate?.slideId ? [candidate.slideId] : undefined);
  const readOnlyProof =
    candidate?.rebuildVisual === "proof" &&
    !candidate.draft?.slides[0]?.nativeRegions?.length;
  const currentCandidate =
    candidate?.rebuildVisual === "proof"
      ? jobs.data?.jobs.some((j) => j.id === candidate.id && j.currentProof)
      : candidate?.revision === load.data.revision;
  const proofJobs = (jobs.data?.jobs ?? []).filter(
    (j, i, all) =>
      j.currentProof &&
      !all
        .slice(0, i)
        .some((other) => other.currentProof && other.slideId === j.slideId),
  );
  const pendingProofPages = document.slides.filter(
    (s) =>
      !proofJobs.some(
        (j) => j.slideId === s.id && !["failed", "cancelled"].includes(j.state),
      ),
  );
  const proposed =
    candidate?.draft && !readOnlyProof
      ? composePresentationRevision(
          document,
          candidate.draft,
          candidateScope,
          candidate.preserveVisual !== false,
          (index) => `candidate-${index}`,
        )
      : undefined;
  const visibleCandidate = proposed?.slides.flatMap((slide, index) =>
    !candidateScope ||
    candidateScope.includes(slide.id) ||
    slide.id.startsWith("candidate-")
      ? [{ slide, index }]
      : [],
  );
  const repeatTarget =
    candidate?.rebuildVisual === "regions"
      ? document.slides.find((slide) => slide.id === candidate.slideId)
      : undefined;
  const repeatedValues = repeatTarget
    ? repeatedPresentationValues(
        repeatTarget,
        candidate?.draft?.slides[0]?.nativeRegions ?? [],
      )
    : [];
  const historical = versionData.data?.document;
  const oldById = new Map(historical?.slides.map((slide) => [slide.id, slide]));
  const newById = new Map(document.slides.map((slide) => [slide.id, slide]));
  const changedIds = historical
    ? [...new Set([...oldById.keys(), ...newById.keys()])].filter(
        (slideId) =>
          historical.style !== document.style ||
          JSON.stringify(historical.materials) !==
            JSON.stringify(document.materials) ||
          JSON.stringify(oldById.get(slideId)) !==
            JSON.stringify(newById.get(slideId)) ||
          historical.slides.findIndex((slide) => slide.id === slideId) !==
            document.slides.findIndex((slide) => slide.id === slideId),
      )
    : [];
  return (
    <section className="presentation-workspace">
      <div className="presentation-workspace-toolbar">
        <Link to="/presentations">演示文稿</Link>
        <h1>{load.data.name}</h1>
        <Button
          type="button"
          disabled={busy}
          onClick={() => setShowHistory(true)}
        >
          版本历史
        </Button>
        <Button
          disabled={busy || !document.slides.length}
          onClick={() =>
            void run(async () => {
              const saved = await save();
              const latest = await api<PresentationSnapshot>(
                endpoint,
                undefined,
                lifetime.current!.signal,
              );
              state.queries.setQueryData(["presentation", id], latest);
              setPinned(latest.revision === saved.revision ? saved : latest);
            })
          }
        >
          预览整稿
        </Button>
        <Button
          type="button"
          disabled={!document.slides.length || busy}
          onClick={() => setShowPreflight(true)}
        >
          交付检查
        </Button>
        <Button
          disabled={busy || !unrenderedPages.length}
          onClick={() => setVisual({ pages: unrenderedPages, fullPage: true })}
        >
          生成整稿视觉页
        </Button>

        <Select
          aria-label="演示主题"
          value={document.style ?? "engineering"}
          disabled={busy}
          options={presentationStyles.map((value) => ({
            value,
            label: styleLabels[value],
          }))}
          onChange={(style) => change({ ...document, style })}
        />

        <Button
          disabled={!draft || busy}
          onClick={() =>
            void run(async () => {
              await save();
            })
          }
        >
          保存
        </Button>
        <Button
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await save();
              setShowCodex(true);
            })
          }
        >
          在 Codex 中继续
        </Button>
        <Select
          aria-label="导出格式"
          value={exportFormat}
          onChange={setExportFormat}
          options={[
            { value: "pptx", label: "PowerPoint" },
            { value: "pdf", label: "PDF" },
            { value: "images", label: "逐页 PNG" },
          ]}
        />
        <Button
          disabled={busy || !document.slides.length}
          onClick={() =>
            warnings.length || renderProblems?.length
              ? setShowPreflight(true)
              : download(exportFormat)
          }
        >
          导出{" "}
          {exportFormat === "images" ? "逐页 PNG" : exportFormat.toUpperCase()}
        </Button>
      </div>
      {error && <Alert type="error" title={error} />}
      {conflict && (
        <div className="presentation-actions">
          <Button
            disabled={busy}
            onClick={async () => {
              if (
                draft &&
                !(await confirm("加载新版会清除本页尚未保存的修改。"))
              )
                return;
              void run(async () => {
                const latest = await api<PresentationSnapshot>(
                  endpoint,
                  undefined,
                  lifetime.current!.signal,
                );
                state.queries.setQueryData(["presentation", id], latest);
                unconfirmedSave.current = undefined;
                setDraft(undefined);
                setTarget(undefined);
                setRange([]);
                setConflict(false);
              });
            }}
          >
            加载新版
          </Button>
          {draft && (
            <Button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const copy = await api<PresentationSnapshot>(
                    `${endpoint}/copy`,
                    draft.document,
                    lifetime.current!.signal,
                  );
                  state.queries.setQueryData(["presentation", copy.id], copy);
                  setDraft(undefined);
                  setConflict(false);
                  setCopyToOpen(copy.id);
                })
              }
            >
              将本地修改另存为副本
            </Button>
          )}
        </div>
      )}
      <div className="presentation-workspace-body">
        {focused ? (
          <section className="presentation-focus">
            <div className="presentation-actions">
              <Button disabled={busy} onClick={() => openFocus()}>
                返回画布
              </Button>
              <strong>{focused.title}</strong>
            </div>
            <div className="presentation-focus-stage" inert={busy}>
              <div>
                {focused.nativeRegions?.length &&
                inspector &&
                rebuildTarget?.mode !== "regions" &&
                !focused.locked ? (
                  <PresentationLayers
                    key={focused.id}
                    inspector={inspector}
                    document={document}
                    slide={focused}
                    preview={drawPreview}
                    onCancel={() => {}}
                    onApply={(nativeRegions) =>
                      change({
                        ...document,
                        slides: document.slides.map((s) =>
                          s.id === focused.id ? { ...s, nativeRegions } : s,
                        ),
                      })
                    }
                  />
                ) : focused.fullPageSourceId && !focused.locked ? (
                  <PresentationSelection
                    key={focused.id}
                    box={marked}
                    disabled={busy}
                    onSelect={(box) => {
                      setMarkedBase(focused.fullPageSourceId);
                      setMarked(box);
                      prepareRebuild(focused, "regions");
                      setInstruction(instruction);
                    }}
                  >
                    {drawPreview(focused)}
                  </PresentationSelection>
                ) : (
                  drawPreview(focused)
                )}
              </div>
            </div>
          </section>
        ) : (
          <div className="presentation-board">
            <div className="presentation-actions">
              <Button
                disabled={busy || document.materials.length >= 80}
                onClick={() => setMaterialDialog(true)}
              >
                添加文案
              </Button>
              <Button
                type="button"
                disabled={busy || document.materials.length >= 80}
                onClick={() => setDataDialog(true)}
              >
                添加数据表
              </Button>
              <Upload
                accept="image/png,image/jpeg,image/webp"
                showUploadList={false}
                disabled={busy || document.materials.length >= 80}
                beforeUpload={(file) => {
                  void run(async () => {
                    if (file.size > 20 * 1024 * 1024)
                      throw new ApiError("INVALID_IMAGE");
                    const asset = await api<{ id: string }>(
                      "/images/uploads",
                      file,
                      lifetime.current!.signal,
                    );
                    addMaterial({
                      kind: "image",
                      label: file.name.slice(0, 120),
                      assetId: asset.id,
                    });
                  });
                  return false;
                }}
              >
                <Button disabled={busy || document.materials.length >= 80}>
                  上传图片
                </Button>
              </Upload>
              <Upload
                accept="image/png,image/jpeg,image/webp"
                showUploadList={false}
                disabled={busy || document.materials.length >= 80}
                beforeUpload={(file) => {
                  void run(async () => {
                    if (file.size > 20 * 1024 * 1024)
                      throw new ApiError("INVALID_IMAGE");
                    if (canvasPages.length >= 30)
                      throw new Error("画布最多保留 30 份独立页稿。");
                    const bitmap = await createImageBitmap(file);
                    const aspect = bitmap.width / bitmap.height;
                    bitmap.close();
                    if (Math.abs((aspect * 9) / 16 - 1) > 0.005)
                      throw new ApiError("PRESENTATION_PAGE_OUTPUT_ASPECT");
                    const asset = await api<{ id: string }>(
                      "/images/uploads",
                      file,
                      lifetime.current!.signal,
                    );
                    const label = file.name.slice(0, 100),
                      source = crypto.randomUUID(),
                      index = canvasPages.length;
                    const page: PresentationSlide = {
                      id: crypto.randomUUID(),
                      title: label,
                      fullPageSourceId: source,
                      x: 400 + (index % 4) * 320,
                      y: 540 + Math.floor(index / 4) * 240,
                      body: [],
                      sourceIds: [],
                      layout: "text",
                    };
                    const snapshot = {
                      revision: draft?.revision ?? load.data.revision,
                      document: {
                        ...document,
                        materials: [
                          ...document.materials,
                          {
                            id: source,
                            assetId: asset.id,
                            label,
                            kind: "image" as const,
                            role: "page-draft" as const,
                            x: page.x,
                            y: page.y,
                          },
                        ],
                        canvasPages: [...canvasPages, page],
                      },
                    };
                    setDraft(snapshot);
                    await save(snapshot);
                  });
                  return false;
                }}
              >
                <Button disabled={busy || document.materials.length >= 80}>
                  导入页面稿
                </Button>
              </Upload>
            </div>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              fitView
              nodesDraggable={!busy}
              nodesConnectable={false}
              deleteKeyCode={null}
              minZoom={0.15}
              onNodeDoubleClick={(_, node) => {
                const slide = document.slides.find((s) => s.id === node.id);
                if (slide) openFocus(slide);
              }}
              onNodeClick={(event, node) => {
                const slide = document.slides.find(
                  (item) => item.id === node.id,
                );
                if (!slide) {
                  if (canvasPages.some((s) => s.id === node.id))
                    setActive(node.id);
                  if (
                    document.materials.some(
                      (item) => item.id === node.id && item.kind === "data",
                    )
                  )
                    setDataSourceId(node.id);
                  return;
                }
                setActive(node.id);
                if (event.shiftKey && !slide.locked) {
                  setTarget(undefined);
                  setRange((previous) =>
                    previous.includes(slide.id)
                      ? previous.filter((id) => id !== slide.id)
                      : [...previous, slide.id],
                  );
                }
              }}
              onNodesChange={(changes) => {
                if (inFlight.current) return;
                const positions = new Map(
                  changes.flatMap((item) =>
                    item.type === "position" && item.position
                      ? [[item.id, item.position]]
                      : [],
                  ),
                );
                if (!positions.size) return;
                const update = <T extends { id: string; x: number; y: number }>(
                  item: T,
                ): T => {
                  const position = positions.get(item.id);
                  return position
                    ? {
                        ...item,
                        x: Math.round(
                          Math.max(-100000, Math.min(100000, position.x)),
                        ),
                        y: Math.round(
                          Math.max(-100000, Math.min(100000, position.y)),
                        ),
                      }
                    : item;
                };
                setDraft((current) => {
                  const content = current?.document ?? document;
                  return {
                    document: {
                      ...content,
                      materials: content.materials.map(update),
                      slides: content.slides.map(update),
                      canvasPages: content.canvasPages?.map(update),
                    },
                    revision: current?.revision ?? load.data.revision,
                  };
                });
              }}
            >
              <Background />
              <Controls showInteractive={false} />
            </ReactFlow>
          </div>
        )}
        <aside className="presentation-agent" aria-label="演示 Agent">
          {focused && <div ref={setInspector} inert={busy} />}
          <h2>演示 Agent</h2>
          <label htmlFor="presentation-instruction">汇报目标或修改要求</label>
          <Input.TextArea
            id="presentation-instruction"
            rows={4}
            maxLength={instructionLimit}
            value={instruction}
            onChange={(event) => setInstruction(event.target.value)}
            disabled={busy}
            placeholder="给谁讲、想讲清什么、有哪些资料需要保留？"
          />
          {instruction.trim().length > instructionLimit && (
            <Alert
              type="warning"
              title="合并后的修改要求超过 4,000 字，请精简后再提交。"
            />
          )}
          {document.materials.length > 0 && (
            <details open={!focused && !allPages.length ? true : undefined}>
              <summary>本轮引用材料 · {selectedSources.length}</summary>
              <fieldset>
                {document.materials.map((item) => (
                  <div key={item.id} className="presentation-material-choice">
                    <Checkbox
                      checked={selectedSources.includes(item.id)}
                      disabled={busy}
                      onChange={(event) =>
                        setSources(
                          event.target.checked
                            ? [...selectedSources, item.id]
                            : selectedSources.filter((id) => id !== item.id),
                        )
                      }
                    >
                      {item.label}
                    </Checkbox>
                    {item.kind === "image" && (
                      <Select
                        size="small"
                        aria-label={`${item.label}用途`}
                        value={
                          item.role === "page-draft"
                            ? undefined
                            : (item.role ?? "content")
                        }
                        placeholder={
                          item.role === "page-draft"
                            ? roleLabels["page-draft"]
                            : undefined
                        }
                        disabled={busy || item.role === "page-draft"}
                        options={presentationImageRoles.map((value) => ({
                          value,
                          label: roleLabels[value],
                          disabled:
                            value !== "content" &&
                            allPages.some(
                              (slide) =>
                                slide.imageSourceId === item.id ||
                                slide.expression?.evidence.some(
                                  (evidence) =>
                                    evidence.kind === "image" &&
                                    evidence.sourceId === item.id,
                                ),
                            ),
                        }))}
                        onChange={(role) =>
                          change({
                            ...document,
                            materials: document.materials.map((material) =>
                              material.kind === "image"
                                ? material.id === item.id
                                  ? { ...material, role }
                                  : ["header", "footer"].includes(role) &&
                                      material.role === role
                                    ? { ...material, role: "content" }
                                    : material
                                : material,
                            ),
                          })
                        }
                      />
                    )}
                    {looseImages.some((m) => m.id === item.id) && (
                      <Button
                        disabled={busy || document.slides.length >= 30}
                        onClick={() => setInsertion(item.id)}
                      >
                        用此底图加入整稿…
                      </Button>
                    )}
                    <Button
                      type="button"
                      disabled={
                        busy ||
                        allPages.some(
                          (slide) =>
                            slide.sourceIds.includes(item.id) ||
                            slide.fullPageSourceId === item.id,
                        )
                      }
                      onClick={() =>
                        change({
                          ...document,
                          materials: document.materials.filter(
                            (material) => material.id !== item.id,
                          ),
                        })
                      }
                    >
                      移除
                    </Button>
                  </div>
                ))}
              </fieldset>
            </details>
          )}
          {document.materials.some((item) => item.kind === "image") && (
            <Checkbox
              checked={vision}
              disabled={busy}
              onChange={(event) => setVision(event.target.checked)}
            >
              让 Agent 查看所选图片（最多 4 张）
            </Checkbox>
          )}
          {!focused && (
            <Select
              disabled={busy}
              value={target ?? "all"}
              aria-label="修改范围"
              options={[
                { value: "all", label: "整份演示文稿" },
                { value: "canvas", label: "独立画布页稿" },
                ...document.slides.map((slide, index) => ({
                  value: slide.id,
                  label: `${index + 1}. ${slide.title}`,
                  disabled: !!slide.locked,
                })),
              ]}
              onChange={(value) => {
                setRange([]);
                setTarget(value === "all" ? undefined : value);
              }}
            />
          )}
          {!focused && target !== "canvas" && document.slides.length > 1 && (
            <Select
              mode="multiple"
              aria-label="跨页修改范围"
              placeholder="选页改稿，也可在画布按 Shift 点选"
              value={range}
              disabled={busy}
              options={document.slides.map((slide, index) => ({
                value: slide.id,
                label: `${index + 1}. ${slide.title}`,
                disabled: !!slide.locked,
              }))}
              onChange={(next) => {
                setTarget(undefined);
                setRange(next);
              }}
            />
          )}
          {target !== "canvas" &&
            !focused?.fullPageSourceId &&
            !rebuildTarget &&
            (target || range.length > 0) && (
              <Checkbox
                checked={preserveVisual}
                disabled={busy}
                onChange={(event) => setPreserveVisual(event.target.checked)}
              >
                保留所选页面已采用的配图
              </Checkbox>
            )}
          {target && target !== "canvas" && !focused?.fullPageSourceId && (
            <Checkbox
              disabled={busy}
              checked={reviewSlide}
              onChange={(event) => setReviewSlide(event.target.checked)}
            >
              让 Agent 检查本页渲染图
            </Checkbox>
          )}
          {rebuildTarget && (
            <Alert
              type="info"
              title={
                rebuildTarget.mode === "check"
                  ? "核对整页视觉稿，返回发现的问题。"
                  : rebuildTarget.mode === "regions"
                    ? "填写要转为可编辑的文字或图表。原视觉稿作为底图，局部覆盖效果可在候选中核对。"
                    : "将当前视觉稿作为重建参考。"
              }
              action={
                <Button
                  disabled={busy}
                  onClick={() => {
                    setMarked(undefined);
                    setSources(rebuildTarget.priorSources);
                    setRebuildTarget(undefined);
                    setReviewSlide(false);
                    setInstruction("");
                    setPreserveVisual(true);
                  }}
                >
                  取消本次操作
                </Button>
              }
            />
          )}
          {renderRepair && (
            <div className="presentation-actions">
              {renderRepairProblem && (
                <Alert type="warning" title={renderRepairProblem} />
              )}
              <Button
                disabled={busy}
                onClick={() => {
                  setSources(renderRepair.priorSources);
                  setInstruction("");
                  setReviewSlide(false);
                  setRenderRepair(undefined);
                }}
              >
                取消本次渲染返工
              </Button>
            </div>
          )}
          <Button
            className="primary"
            disabled={
              busy ||
              !instruction.trim() ||
              instruction.trim().length > instructionLimit ||
              !!focused?.locked ||
              !!renderRepairProblem ||
              (!!rebuildTarget &&
                (rebuildTarget.slideId !== target || !reviewSlide))
            }
            onClick={() =>
              void run(async () => {
                if (renderRepairProblem) return;
                const current = await save();
                const focusedRegionEdit =
                  focused?.fullPageSourceId &&
                  !rebuildTarget &&
                  !renderRepair &&
                  focused.id === target;
                const input = {
                  revision: current.revision,
                  instruction: instruction.trim(),
                  materialIds: selectedSources,
                  ...(target === "canvas"
                    ? { canvasOnly: true }
                    : {
                        slideId:
                          target ?? (range.length === 1 ? range[0] : undefined),
                      }),
                  ...(range.length > 1 && { slideIds: range }),
                  ...(focused &&
                    marked &&
                    rebuildTarget?.mode === "regions" &&
                    target === focused.id && { selection: marked }),
                  ...(vision && { vision: true }),
                  ...(target &&
                    target !== "canvas" &&
                    (reviewSlide || focusedRegionEdit) && {
                      reviewSlide: true,
                    }),
                  ...(focusedRegionEdit && {
                    rebuildVisual: "regions" as const,
                    preserveVisual: false,
                  }),
                  ...(target &&
                    target === rebuildTarget?.slideId &&
                    reviewSlide && { rebuildVisual: rebuildTarget.mode }),
                  ...((target || range.length) &&
                    !preserveVisual && { preserveVisual: false }),
                };
                const fingerprint = JSON.stringify(input);
                if (retry.current?.fingerprint !== fingerprint)
                  retry.current = {
                    fingerprint,
                    requestKey: crypto.randomUUID(),
                  };
                await api(
                  `${endpoint}/jobs`,
                  { ...input, requestKey: retry.current.requestKey },
                  lifetime.current!.signal,
                );
                retry.current = null;
                setMarked(undefined);
                if (rebuildTarget) {
                  setSources(rebuildTarget.priorSources);
                  setRebuildTarget(undefined);
                  setReviewSlide(false);
                  setPreserveVisual(true);
                }
                if (renderRepair) {
                  setSources(renderRepair.priorSources);
                  setReviewSlide(false);
                  setRenderRepair(undefined);
                }
                setInstruction("");
                await jobs.refetch();
              })
            }
          >
            {target === "canvas"
              ? "生成画布页稿方案"
              : rebuildTarget?.mode === "check"
                ? "请 Agent 核对本页"
                : range.length > 1
                  ? "请 Agent 修改选中页面"
                  : target || range.length
                    ? "请 Agent 修改本页"
                    : "请 Agent 编排整稿"}
          </Button>
          {jobs.error && <Alert type="error" title={errorText(jobs.error)} />}
          {jobs.data?.jobs
            .filter(
              (job) =>
                !focused ||
                job.slideId === focused.id ||
                job.scope?.includes(focused.id),
            )
            .map((job) => (
              <article className="presentation-job" key={job.id}>
                <strong>{job.instruction}</strong>
                <span>
                  {
                    {
                      queued: "排队中",
                      running: "编排中",
                      succeeded:
                        job.rebuildVisual === "check"
                          ? "已核对"
                          : job.appliedRevision === null
                            ? "待审阅"
                            : "已采用",
                      failed: "未完成",
                      cancelled: "已取消",
                    }[job.state]
                  }
                </span>
                {job.errorCode && (
                  <small>{new ApiError(job.errorCode).message}</small>
                )}
                {job.draft && (
                  <Button type="button" onClick={() => setCandidate(job)}>
                    查看方案
                  </Button>
                )}
                {["queued", "running"].includes(job.state) && (
                  <Button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await api(
                          `/agent/jobs/${job.id}/cancel`,
                          {},
                          lifetime.current!.signal,
                        );
                        await jobs.refetch();
                      })
                    }
                  >
                    取消
                  </Button>
                )}
              </article>
            ))}
          {activeSlide && (
            <section className="presentation-selected">
              {focused && (
                <Button
                  disabled={busy || focused.locked}
                  onClick={() =>
                    setVisual({ pages: [focused], fullPage: true })
                  }
                >
                  {focused.nativeRegions?.some(needsTextureRepair)
                    ? "修复纹理底图"
                    : focused.fullPageSourceId
                      ? "改背景"
                      : usesOriginalProjection(focused)
                        ? "改为整页视觉稿"
                        : "生成视觉稿"}
                </Button>
              )}
              <details open={!focused ? true : undefined}>
                <summary hidden={!focused}>页面设置</summary>
                {!focused && <h3>{activeSlide.title}</h3>}
                {activeSlide.expression && (
                  <details>
                    <summary>页面证据与资料缺口</summary>
                    <ul>
                      {describeSlideEvidence(
                        activeSlide.expression,
                        document.materials,
                      ).map((item, index) => (
                        <li key={index}>{item}</li>
                      ))}
                      {activeSlide.expression.gaps?.map((gap, index) => (
                        <li key={`gap-${index}`}>待确认 · {gap}</li>
                      ))}
                    </ul>
                  </details>
                )}
                <Checkbox
                  checked={!!activeSlide.locked}
                  disabled={busy}
                  onChange={(event) => {
                    if (event.target.checked) {
                      setRange((ids) =>
                        ids.filter((id) => id !== activeSlide.id),
                      );
                      if (activeSlide.id === target) setTarget(undefined);
                    }
                    change({
                      ...document,
                      slides: document.slides.map((item) =>
                        item.id === activeSlide.id
                          ? { ...item, locked: event.target.checked }
                          : item,
                      ),
                    });
                  }}
                >
                  锁定本页
                </Checkbox>
                {(activeSlide.deliveryText ||
                  activeSlide.expression?.evidence.some(
                    (item) =>
                      item.kind === "quote" &&
                      item.quote.length <= 85 &&
                      !/[\r\n]/u.test(item.quote),
                  )) && (
                  <Select
                    aria-label="送审核定文案"
                    allowClear
                    placeholder="选择送审核定文案"
                    disabled={busy || activeSlide.locked}
                    value={
                      activeSlide.deliveryText
                        ? JSON.stringify(activeSlide.deliveryText)
                        : undefined
                    }
                    options={[
                      ...new Map(
                        [
                          ...(activeSlide.deliveryText
                            ? [activeSlide.deliveryText]
                            : []),
                          ...(activeSlide.expression?.evidence.flatMap(
                            (item) =>
                              item.kind === "quote" &&
                              item.quote.length <= 85 &&
                              !/[\r\n]/u.test(item.quote)
                                ? [
                                    {
                                      sourceId: item.sourceId,
                                      quote: item.quote,
                                    },
                                  ]
                                : [],
                          ) ?? []),
                        ].map((item) => [
                          JSON.stringify(item),
                          { label: item.quote, value: JSON.stringify(item) },
                        ]),
                      ).values(),
                    ]}
                    onChange={(value) =>
                      change({
                        ...document,
                        slides: document.slides.map((item) =>
                          item.id === activeSlide.id
                            ? {
                                ...item,
                                deliveryText: value
                                  ? JSON.parse(value)
                                  : undefined,
                                protectedVisual: undefined,
                                nativeMetrics: undefined,
                                fullPageSourceId: undefined,
                                nativeRegions: undefined,
                              }
                            : item,
                        ),
                      })
                    }
                  />
                )}
                {hasDeliveryEvidence(activeSlide) && (
                  <Button
                    disabled={
                      busy ||
                      !!activeSlide.locked ||
                      !!activeSlide.nativeRegions?.length ||
                      !!activeSlide.chart
                    }
                    onClick={() =>
                      change({
                        ...document,
                        slides: document.slides.map((item) =>
                          item.id === activeSlide.id
                            ? {
                                ...item,
                                projectOriginal:
                                  item.projectOriginal && !item.fullPageSourceId
                                    ? undefined
                                    : true,
                                fullPageSourceId: undefined,
                                protectedVisual: undefined,
                                nativeMetrics: undefined,
                              }
                            : item,
                        ),
                      })
                    }
                  >
                    {activeSlide.projectOriginal &&
                    !activeSlide.fullPageSourceId
                      ? "恢复常规图文版式"
                      : "放大原图放映"}
                  </Button>
                )}
                {activeSlide.sourceIds.length ? (
                  activeSlide.sourceIds.map((id) => (
                    <div key={id} className="presentation-material-choice">
                      <span>
                        {
                          document.materials.find((item) => item.id === id)
                            ?.label
                        }
                      </span>
                      <Button
                        type="button"
                        disabled={
                          busy ||
                          !!activeSlide.locked ||
                          activeSlide.deliveryText?.sourceId === id ||
                          (activeSlide.nativeMetrics &&
                            activeSlide.expression?.focus?.kind === "metrics" &&
                            activeSlide.expression.focus.cells.some(
                              (cell) => cell.sourceId === id,
                            )) ||
                          (activeSlide.protectedVisual &&
                            hasDeliveryEvidence(activeSlide) &&
                            id === activeSlide.imageSourceId)
                        }
                        onClick={() =>
                          change({
                            ...document,
                            slides: document.slides.map((slide) =>
                              slide.id === activeSlide.id
                                ? {
                                    ...slide,
                                    ...(slide.expression && {
                                      expression: {
                                        ...slide.expression,
                                        evidence: slide.expression.evidence
                                          .filter(
                                            (item) => item.sourceId !== id,
                                          )
                                          .map((item) =>
                                            item.kind === "image" &&
                                            item.followUpSourceId === id
                                              ? {
                                                  ...item,
                                                  followUpSourceId: undefined,
                                                  followUpScope: undefined,
                                                }
                                              : item,
                                          ),
                                        ...((slide.imageSourceId === id ||
                                          (slide.expression.focus?.kind ===
                                            "metrics" &&
                                            slide.expression.focus.cells.some(
                                              (cell) => cell.sourceId === id,
                                            ))) && { focus: undefined }),
                                      },
                                    }),
                                    sourceIds: slide.sourceIds.filter(
                                      (sourceId) => sourceId !== id,
                                    ),
                                    ...(slide.nativeRegions && {
                                      nativeRegions: slide.nativeRegions.some(
                                        (region) =>
                                          region.kind === "text" ||
                                          region.chart.sourceId !== id,
                                      )
                                        ? slide.nativeRegions.filter(
                                            (region) =>
                                              region.kind === "text" ||
                                              region.chart.sourceId !== id,
                                          )
                                        : undefined,
                                    }),
                                    ...(slide.chart?.sourceId === id && {
                                      chart: undefined,
                                      layout: "text" as const,
                                    }),
                                    ...(slide.imageSourceId === id && {
                                      imageSourceId: undefined,
                                      layout:
                                        slide.layout === "image-right"
                                          ? "text"
                                          : slide.layout,
                                    }),
                                  }
                                : slide,
                            ),
                          })
                        }
                      >
                        解除本页引用
                      </Button>
                    </div>
                  ))
                ) : (
                  <p>本页未引用画布材料</p>
                )}
                <div className="presentation-actions">
                  <Button
                    type="button"
                    disabled={busy || document.slides[0]?.id === activeSlide.id}
                    onClick={() => movePage(activeSlide.id, -1)}
                  >
                    前移一页
                  </Button>
                  <Button
                    type="button"
                    disabled={
                      busy || document.slides.at(-1)?.id === activeSlide.id
                    }
                    onClick={() => movePage(activeSlide.id, 1)}
                  >
                    后移一页
                  </Button>
                  <Button
                    type="button"
                    disabled={busy || !!activeSlide.locked}
                    onClick={() => {
                      if (activeSlide.nativeRegions?.length) {
                        prepareRebuild(activeSlide, "regions");
                        return;
                      }
                      setRange([]);
                      setTarget(activeSlide.id);
                      window.document
                        .getElementById("presentation-instruction")
                        ?.focus();
                    }}
                  >
                    交给 Agent 改
                  </Button>
                  <Button
                    type="button"
                    disabled={
                      busy ||
                      activeSlide.locked ||
                      !!activeSlide.nativeRegions?.length ||
                      !!activeSlide.chart ||
                      hasProtectedPresentationVisual(activeSlide)
                    }
                    title={
                      hasProtectedPresentationVisual(activeSlide)
                        ? "此页有可编辑的重点内容或图片证据，可先请 Agent 调整页面表达。"
                        : undefined
                    }
                    onClick={() => setVisual({ pages: [activeSlide] })}
                  >
                    生成本页配图
                  </Button>

                  <Button
                    disabled={busy || activeSlide.locked}
                    onClick={() =>
                      setVisual({ pages: [activeSlide], fullPage: true })
                    }
                  >
                    {activeSlide.nativeRegions?.some(needsTextureRepair)
                      ? "修复纹理底图"
                      : activeSlide.fullPageSourceId
                        ? "基于当前视觉稿改图"
                        : usesOriginalProjection(activeSlide)
                          ? "改为整页视觉稿"
                          : "生成本页视觉稿"}
                  </Button>
                  {activeSlide.fullPageSourceId && (
                    <Button
                      disabled={busy || activeSlide.locked}
                      onClick={() => prepareRebuild(activeSlide, "check")}
                    >
                      核对本页视觉稿
                    </Button>
                  )}
                  {activeSlide.fullPageSourceId && (
                    <Button
                      disabled={busy || activeSlide.locked}
                      onClick={() => prepareRebuild(activeSlide, "page")}
                    >
                      转为可编辑页面
                    </Button>
                  )}
                  {activeSlide.fullPageSourceId && (
                    <Button
                      disabled={busy || activeSlide.locked}
                      onClick={() => prepareRebuild(activeSlide, "regions")}
                    >
                      局部转为可编辑
                    </Button>
                  )}

                  {!focused && !!activeSlide.nativeRegions?.length && (
                    <Button
                      disabled={busy || activeSlide.locked}
                      onClick={() => setLayerEditor(true)}
                    >
                      编排本页图层
                    </Button>
                  )}
                  <Button
                    disabled={
                      busy || activeSlide.locked || canvasPages.length >= 30
                    }
                    onClick={() => {
                      persistOrder(
                        document.slides.filter((p) => p.id !== activeSlide.id),
                        false,
                        [...canvasPages, activeSlide],
                      );
                    }}
                  >
                    移回画布
                  </Button>
                  <Button
                    type="button"
                    disabled={busy || !!activeSlide.locked}
                    onClick={async () => {
                      if (
                        !(await confirm(
                          `移除放映页面「${activeSlide.title}」？`,
                        ))
                      )
                        return;
                      change({
                        ...document,
                        slides: document.slides.filter(
                          (slide) => slide.id !== activeSlide.id,
                        ),
                      });
                      setActive(undefined);
                      if (target === activeSlide.id) setTarget(undefined);
                      setRange((ids) =>
                        ids.filter((id) => id !== activeSlide.id),
                      );
                    }}
                  >
                    移除页面
                  </Button>
                </div>
              </details>
            </section>
          )}
          {visuals.error && (
            <Alert type="error" title={errorText(visuals.error)} />
          )}
          {!!visuals.data?.tasks.length && (
            <section className="presentation-selected">
              <h3>视觉任务</h3>
              {visuals.data.tasks
                .filter(
                  (task) =>
                    !focused || task.presentation?.slideId === focused.id,
                )
                .map((task) => {
                  const page = allPages.find(
                    (slide) => slide.id === task.presentation?.slideId,
                  );
                  const fullPage =
                    task.presentation?.visualKind === "full-page";
                  const output = task.outputs.find((item) => !item.deleted);
                  const canCancel =
                    task.state === "queued" || task.state === "running";
                  return (
                    <article key={task.id} className="presentation-job">
                      <strong>
                        {page?.title ?? "已移除页面"}
                        {fullPage ? " · 整页视觉稿" : ""}
                      </strong>
                      <span>
                        {task.pendingReview
                          ? "结果待核验"
                          : {
                              queued: "排队中",
                              running: "生成中",
                              succeeded: "已生成",
                              partial: "部分完成",
                              failed: "未完成",
                              cancelled: "已取消",
                            }[task.state]}
                      </span>
                      {task.errorCode && (
                        <small>{new ApiError(task.errorCode).message}</small>
                      )}
                      {output &&
                        fullPage &&
                        page?.nativeRegions?.some(
                          (r) => r.kind === "text" && r.texturedBackground,
                        ) && (
                          <details
                            open={
                              task.presentation?.repairTexture &&
                              task.presentation.appliedRevision === null
                            }
                          >
                            <summary>检查叠字前的底图</summary>
                            <img
                              className="presentation-visual-result"
                              src={imageUrl(output.id)}
                              alt="用于检查旧字残留的底图"
                            />
                          </details>
                        )}
                      {output &&
                        (fullPage && page ? (
                          <SlidePreview
                            slide={{
                              ...page,
                              fullPageSourceId: output.id,
                              nativeRegions: layersOnNewBackground(
                                page.nativeRegions,
                                !!task.presentation?.repairTexture,
                              ),
                              protectedVisual:
                                task.presentation?.deliveryProtection,
                              nativeMetrics: task.presentation?.nativeMetrics,
                            }}
                            page={Math.max(
                              1,
                              document.slides.indexOf(page) + 1,
                            )}
                            materials={[
                              ...document.materials,
                              {
                                kind: "image",
                                id: output.id,
                                assetId: output.id,
                                role: "page-draft",
                                x: 0,
                                y: 0,
                                label: "生成的整页视觉稿",
                              },
                            ]}
                            style={document.style}
                          />
                        ) : (
                          <img
                            className="presentation-visual-result"
                            src={imageUrl(output.id)}
                            alt="生成的配图"
                          />
                        ))}
                      {fullPage && page && (
                        <details>
                          <summary>核对画布上的文案和数据</summary>
                          <SlidePreview
                            slide={{
                              ...page,
                              fullPageSourceId: undefined,
                              protectedVisual: undefined,
                              nativeMetrics: undefined,
                            }}
                            page={Math.max(
                              1,
                              document.slides.indexOf(page) + 1,
                            )}
                            materials={document.materials}
                            style={document.style}
                          />
                          <strong>{page.title}</strong>
                          <ul>
                            {page.body.map((line, index) => (
                              <li key={index}>{line}</li>
                            ))}
                          </ul>
                        </details>
                      )}
                      {output &&
                        page &&
                        task.presentation?.appliedRevision === null && (
                          <Button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void run(async () => {
                                const current = await save();
                                const acceptNewer =
                                  task.presentation?.revision !==
                                  current.revision;
                                if (
                                  acceptNewer &&
                                  !fullPage &&
                                  !(await confirm(
                                    "这张配图为较早的文稿版本生成。采用会替换当前页面的配图，请确认已核对页面和结果。",
                                  ))
                                )
                                  return;
                                if (
                                  task.presentation?.repairTexture &&
                                  !(await confirm(
                                    "已检查叠字前的底图，确认所有待拆文字和残笔均已清除？",
                                  ))
                                )
                                  return;
                                const saved = await api<PresentationSnapshot>(
                                  `${endpoint}/visuals/${task.id}/apply`,
                                  {
                                    revision: current.revision,
                                    acceptNewer,
                                    textureVerified:
                                      !!task.presentation?.repairTexture,
                                  },
                                  lifetime.current!.signal,
                                );
                                state.queries.setQueryData(
                                  ["presentation", id],
                                  saved,
                                );
                                await visuals.refetch();
                              })
                            }
                          >
                            {fullPage
                              ? "采用为整页视觉稿"
                              : task.presentation?.revision ===
                                    load.data.revision && !draft
                                ? "采用为本页配图"
                                : "复核较早版本的配图"}
                          </Button>
                        )}
                      {canCancel && (
                        <Button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              await api(
                                `${endpoint}/visuals/${task.id}/cancel`,
                                {},
                                lifetime.current!.signal,
                              );
                              await visuals.refetch();
                            })
                          }
                        >
                          取消配图任务
                        </Button>
                      )}
                    </article>
                  );
                })}
            </section>
          )}
        </aside>
      </div>
      <PresentationStrip
        slides={document.slides}
        active={active}
        busy={busy}
        pick={insertion}
        pending={
          new Set([
            ...(jobs.data?.jobs ?? [])
              .filter(
                (j) =>
                  j.draft &&
                  j.appliedRevision === null &&
                  j.rebuildVisual !== "check" &&
                  j.revision === load.data.revision,
              )
              .flatMap((j) => j.scope ?? (j.slideId ? [j.slideId] : [])),
            ...(visuals.data?.tasks ?? [])
              .filter(
                (t) =>
                  t.state === "succeeded" &&
                  t.outputs.some((o) => !o.deleted) &&
                  t.presentation?.appliedRevision === null,
              )
              .map((t) => t.presentation!.slideId),
          ])
        }
        preview={(slide, page) => (
          <SlidePreview
            slide={slide}
            page={page}
            materials={document.materials}
            style={document.style}
          />
        )}
        onOpen={openFocus}
        onDrop={dropPage}
        onCancel={() => setInsertion(undefined)}
        onUndo={
          orderUndo &&
          JSON.stringify(orderUndo.after) === JSON.stringify(document.slides) &&
          JSON.stringify(orderUndo.afterCanvas) === JSON.stringify(canvasPages)
            ? () => persistOrder(orderUndo.before, true, orderUndo.beforeCanvas)
            : undefined
        }
      />
      {pinned && (
        <Modal
          open
          width={880}
          title={`整稿预览 · v${pinned.revision}`}
          onCancel={() => setPinned(undefined)}
          footer={
            <Button
              disabled={busy}
              onClick={() => download(exportFormat, pinned)}
            >
              导出
              {exportFormat === "images"
                ? "逐页 PNG"
                : exportFormat.toUpperCase()}
            </Button>
          }
        >
          <div className="presentation-deck-preview">
            {pinned.document.slides.map((slide, i) => (
              <figure key={slide.id}>
                <SlidePreview
                  slide={slide}
                  page={i + 1}
                  materials={pinned.document.materials}
                  style={pinned.document.style}
                />
                <figcaption>
                  {i + 1} · {slide.title}
                </figcaption>
              </figure>
            ))}
          </div>
        </Modal>
      )}
      {dataSource?.kind === "data" && (
        <Modal
          title={dataSource.label}
          open
          width={800}
          footer={null}
          onCancel={() => setDataSourceId(undefined)}
        >
          <Table
            pagination={{ pageSize: 10 }}
            size="small"
            rowKey="index"
            columns={dataSource.rows[0].map((label, index) => ({
              title: label,
              key: index,
              render: (_: unknown, item: { cells: string[] }) =>
                item.cells[index],
            }))}
            dataSource={dataSource.rows
              .slice(1)
              .map((cells, index) => ({ cells, index }))}
          />
        </Modal>
      )}
      {layerEditor && activeSlide?.nativeRegions && (
        <PresentationLayers
          key={activeSlide.id}
          document={document}
          slide={activeSlide}
          onCancel={() => setLayerEditor(false)}
          preview={(slide) => (
            <SlidePreview
              slide={slide}
              page={document.slides.indexOf(activeSlide) + 1}
              materials={document.materials}
              style={document.style}
            />
          )}
          onApply={(nativeRegions) => {
            change({
              ...document,
              slides: document.slides.map((s) =>
                s.id === activeSlide.id ? { ...s, nativeRegions } : s,
              ),
            });
            setLayerEditor(false);
          }}
        />
      )}
      {dataDialog && (
        <PresentationDataDialog
          onClose={() => setDataDialog(false)}
          onAdd={(label, rows) => {
            addMaterial({ kind: "data", label, rows });
            setDataDialog(false);
          }}
        />
      )}
      <Modal
        title="交付检查"
        width={650}
        open={showPreflight}
        onCancel={() => {
          proofAdmission.current?.abort();
          setShowPreflight(false);
        }}
        footer={
          <>
            <Button disabled={busy} onClick={() => download("images")}>
              下载逐页 PNG
            </Button>
            <Button disabled={busy} onClick={() => download("pdf")}>
              下载 PDF
            </Button>
            <Button
              className="primary"
              type="button"
              loading={busy}
              onClick={() => download("pptx")}
            >
              {document.slides.some((slide) => slide.fullPageSourceId)
                ? "下载 PPTX"
                : "下载可编辑 PPTX"}
            </Button>
          </>
        }
      >
        {warnings.length ? (
          <>
            <Alert type="warning" title="请在导出前核对以下页面" />
            <ul>
              {warnings.map((item) => (
                <li key={item.page}>
                  第 {item.page} 页 · {item.title} · {item.issues.join("、")}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <Alert type="success" title="版面预检未发现待处理内容" />
        )}
        <Button
          disabled={busy || !jobs.data || (!draft && !pendingProofPages.length)}
          onClick={() =>
            void run(async () => {
              const controller = new AbortController();
              proofAdmission.current = controller;
              const signal = AbortSignal.any([
                controller.signal,
                lifetime.current!.signal,
              ]);
              try {
                const saved = await save();
                for (const slide of saved.document.slides) {
                  if (
                    !draft &&
                    !pendingProofPages.some((s) => s.id === slide.id)
                  )
                    continue;
                  signal.throwIfAborted();
                  const requestKey = crypto.randomUUID();
                  while (true) {
                    try {
                      await api(
                        endpoint + "/jobs",
                        {
                          revision: saved.revision,
                          requestKey,
                          slideId: slide.id,
                          materialIds: slide.sourceIds,
                          rebuildVisual: "proof",
                          reviewSlide: true,
                          preserveVisual: false,
                          instruction:
                            "核对最终页面，修复可以局部纠正的交付错误。",
                        },
                        signal,
                      );
                      break;
                    } catch (err) {
                      if (
                        !(err instanceof ApiError) ||
                        !["SUBMISSION_RATE", "PLANNING_QUEUE_FULL"].includes(
                          err.code,
                        )
                      )
                        throw err;
                      setProofWaiting(true);
                      await jobs.refetch();
                      await new Promise<void>((resolve, reject) => {
                        signal.throwIfAborted();
                        const abort = () => {
                          clearTimeout(timer);
                          reject(signal.reason);
                        };
                        const timer = setTimeout(() => {
                          signal.removeEventListener("abort", abort);
                          resolve();
                        }, 10000);
                        signal.addEventListener("abort", abort, { once: true });
                      });
                    }
                  }
                  setProofWaiting(false);
                }
              } catch (err) {
                if (!controller.signal.aborted) throw err;
              } finally {
                proofAdmission.current = null;
                setProofWaiting(false);
                await jobs.refetch();
              }
            })
          }
        >
          请 Agent 审整稿
        </Button>
        {proofWaiting && (
          <div role="status">
            正在等待审稿队列。
            <Button onClick={() => proofAdmission.current?.abort()}>
              停止提交剩余页
            </Button>
          </div>
        )}
        {error && showPreflight && <Alert type="error" title={error} />}
        {!draft && proofJobs.length > 0 && (
          <p role="status">
            已审 {proofJobs.filter((j) => j.state === "succeeded").length} /{" "}
            {document.slides.length} 页
          </p>
        )}
        {!draft &&
          proofJobs
            .filter(
              (j) =>
                j.appliedRevision === null &&
                (j.errorCode || j.draft?.visualFindings?.length),
            )
            .map((job) => (
              <div key={job.id}>
                第 {document.slides.findIndex((s) => s.id === job.slideId) + 1}{" "}
                页 ·{" "}
                {job.errorCode
                  ? errorText(new ApiError(job.errorCode))
                  : job.draft?.visualFindings?.[0]}
                {job.draft && (
                  <Button
                    onClick={() => {
                      setShowPreflight(false);
                      setCandidate(job);
                    }}
                  >
                    {job.draft.slides[0]?.nativeRegions?.length
                      ? "对照修订"
                      : "查看问题"}
                  </Button>
                )}
              </div>
            ))}
        <h3>页面渲染检查</h3>
        <p>按服务端预览的字宽和行高估算文字是否放得下。</p>
        <Button
          disabled={busy}
          onClick={() =>
            void run(async () => {
              setRenderError("");
              setRenderReport(undefined);
              try {
                const saved = await save();
                setRenderReport(
                  await api<PresentationRenderReport>(
                    `${endpoint}/render-check?revision=${saved.revision}`,
                    undefined,
                    lifetime.current!.signal,
                  ),
                );
              } catch (err) {
                if (!lifetime.current?.signal.aborted)
                  setRenderError(errorText(err));
                throw err;
              }
            })
          }
        >
          {draft ? "保存并逐页检查渲染" : "逐页检查渲染"}
        </Button>
        {renderError && <Alert type="error" title={renderError} />}
        {renderReport && !currentReport && <p>文稿已有改动，请重新检查。</p>}
        {currentReport && (
          <>
            <p>
              已检查版本 {currentReport.revision} · {currentReport.pages.length}{" "}
              页
            </p>
            {renderProblems?.length ? (
              <ol className="presentation-render-problems">
                {renderProblems.map((page) => {
                  const slide = document.slides.find(
                    (item) => item.id === page.slideId,
                  );
                  return (
                    <li key={page.slideId}>
                      <strong>
                        第 {page.page} 页 · {page.title}
                      </strong>
                      {page.status === "unavailable" ? (
                        <p>此页渲染未完成，请检查页面素材后重试。</p>
                      ) : (
                        <>
                          <ul>
                            {page.issues.map((issue, index) => (
                              <li key={index}>
                                {presentationRenderIssueLabels[issue.code]} ·{" "}
                                {issue.excerpt}
                              </li>
                            ))}
                          </ul>
                          <Button
                            disabled={busy || !slide || slide.locked}
                            onClick={() => {
                              if (!slide) return;
                              setActive(slide.id);
                              setRange([]);
                              setTarget(slide.id);
                              if (rebuildTarget) setRebuildTarget(undefined);
                              setRenderRepair({
                                slideId: slide.id,
                                revision: currentReport.revision,
                                priorSources: rebuildTarget
                                  ? rebuildTarget.priorSources
                                  : renderRepair
                                    ? renderRepair.priorSources
                                    : sources,
                              });
                              setReviewSlide(true);
                              setVision(false);
                              setPreserveVisual(true);
                              setSources(slide.sourceIds);
                              const details = page.issues
                                .map(
                                  (issue) =>
                                    `${presentationRenderIssueLabels[issue.code]}「${issue.excerpt}」`,
                                )
                                .join("；");
                              setInstruction(
                                `根据本页渲染图处理以下问题。调整本页文案或表达，保留结论及其证据，避免新增未经验证的内容。
${details}`,
                              );
                              setShowPreflight(false);
                            }}
                          >
                            准备改第 {page.page} 页
                          </Button>
                          {slide?.locked && <span> 页面已锁定</span>}
                        </>
                      )}
                    </li>
                  );
                })}
              </ol>
            ) : (
              <Alert
                type="success"
                title="服务端预览未发现文字截断或明显缩小"
              />
            )}
          </>
        )}
        {document.slides.some((slide) => slide.fullPageSourceId) && (
          <Alert
            type="info"
            title="整页图像中的文字、数字和标注请与画布材料核对。"
          />
        )}
        <p>视觉稿、原生对象和讲者备注随 PPTX 导出。</p>
      </Modal>
      <CodexAccountDialog
        open={showCodex}
        presentationId={id}
        onClose={() => setShowCodex(false)}
      />
      <Modal
        title="版本历史"
        width={900}
        open={showHistory}
        onCancel={() => {
          setShowHistory(false);
          setVersion(undefined);
        }}
        footer={
          version !== undefined &&
          version !== load.data.revision &&
          historical ? (
            <>
              <Button
                type="button"
                disabled={busy}
                onClick={async () => {
                  if (
                    !(await confirm(
                      `移除版本 ${version}？移除后无法从历史恢复它。`,
                    ))
                  )
                    return;
                  void run(async () => {
                    await api(
                      `${endpoint}/versions/${version}/remove`,
                      {},
                      lifetime.current!.signal,
                    );
                    setVersion(undefined);
                    await history.refetch();
                  });
                }}
              >
                移除此历史版本
              </Button>
              <Button
                type="button"
                className="primary"
                disabled={busy}
                onClick={async () => {
                  if (!(await confirm("将此历史版本恢复为一份新的当前版本？")))
                    return;
                  void run(async () => {
                    const current = await save();
                    const restored = await api<PresentationSnapshot>(
                      `${endpoint}/versions/${version}/restore`,
                      { expected: current.revision },
                      lifetime.current!.signal,
                    );
                    state.queries.setQueryData(["presentation", id], restored);
                    setVersion(undefined);
                    setTarget(undefined);
                    setRange([]);
                    await history.refetch();
                  });
                }}
              >
                恢复为新版本
              </Button>
            </>
          ) : null
        }
      >
        <Select
          style={{ width: "100%" }}
          aria-label="选择历史版本"
          virtual={false}
          placeholder="选择版本，与当前文稿对比"
          value={version}
          onChange={setVersion}
          options={history.data?.versions.map((item) => ({
            value: item.revision,
            label: `版本 ${item.revision} · ${new Date(item.createdAt).toLocaleString("zh-CN")}`,
          }))}
        />
        {(history.error || versionData.error) && (
          <Alert
            type="error"
            title={errorText(history.error ?? versionData.error)}
          />
        )}
        {historical && (
          <>
            <p>
              历史版本 {historical.slides.length} 页 · 当前{" "}
              {document.slides.length} 页
            </p>
            {!changedIds.length && <p>页面内容和顺序一致。</p>}
            {changedIds.map((slideId) => {
              const before = oldById.get(slideId);
              const after = newById.get(slideId);
              return (
                <div key={slideId} className="presentation-version-comparison">
                  <div>
                    {before ? (
                      <SlidePreview
                        slide={before}
                        page={historical.slides.indexOf(before) + 1}
                        style={historical.style}
                        materials={historical.materials}
                      />
                    ) : (
                      <p>历史版本中无此页</p>
                    )}
                  </div>
                  <div>
                    {after ? (
                      <SlidePreview
                        slide={after}
                        page={document.slides.indexOf(after) + 1}
                        style={document.style}
                        materials={document.materials}
                      />
                    ) : (
                      <p>当前版本中无此页</p>
                    )}
                  </div>
                </div>
              );
            })}
          </>
        )}
      </Modal>
      {visual && (
        <PresentationVisualDialog
          key={`${visual.pages[0].id}-${visual.fullPage ?? false}`}
          slide={visual.pages[0]}
          fullPage={visual.fullPage}
          pageCount={visual.pages.length}
          materials={document.materials}
          csrfToken={csrfToken}
          busy={busy}
          onCancel={() => {
            if (!busy) setVisual(undefined);
          }}
          onSubmit={(
            input: Omit<
              PresentationImageInput,
              "presentationId" | "revision" | "requestKey"
            >,
          ) =>
            void run(async () => {
              const current = await save();
              const inputs = visual.pages.map((slide) => {
                const content = {
                  ...input,
                  slideId: slide.id,
                  revision: current.revision,
                };
                const fingerprint = JSON.stringify(content);
                const requestKey =
                  visualRetry.current.get(fingerprint) ?? crypto.randomUUID();
                visualRetry.current.set(fingerprint, requestKey);
                return { ...content, requestKey };
              });
              await api(
                `${endpoint}/visuals${inputs.length > 1 ? "/batch" : ""}`,
                inputs.length > 1
                  ? {
                      ...input,
                      slideId: undefined,
                      revision: current.revision,
                      pages: inputs.map(({ slideId, requestKey }) => ({
                        slideId,
                        requestKey,
                      })),
                    }
                  : inputs[0],
                lifetime.current!.signal,
              );
              visualRetry.current.clear();
              setVisual(undefined);
              await visuals.refetch();
            })
          }
        />
      )}

      <Modal
        title="添加文案"
        open={materialDialog}
        onCancel={() => setMaterialDialog(false)}
        footer={null}
        destroyOnHidden
      >
        <Form
          layout="vertical"
          onFinish={({ label, text }) => {
            addMaterial({
              kind: "text",
              label: label.trim(),
              text: text.trim(),
            });
            setMaterialDialog(false);
          }}
        >
          <Form.Item
            name="label"
            label="素材名称"
            rules={[{ required: true, whitespace: true }]}
          >
            <Input maxLength={120} />
          </Form.Item>
          <Form.Item
            name="text"
            label="素材正文"
            rules={[{ required: true, whitespace: true }]}
          >
            <Input.TextArea rows={8} maxLength={12000} />
          </Form.Item>
          <Button className="primary" type="submit">
            加入画布
          </Button>
        </Form>
      </Modal>
      <Modal
        title="审阅 Agent 方案"
        width={760}
        open={!!candidate}
        onCancel={() => setCandidate(undefined)}
        footer={
          candidate?.appliedRevision === null &&
          candidate.rebuildVisual !== "check" &&
          !readOnlyProof ? (
            <>
              {!candidate.scope && !candidate.slideId && (
                <Button
                  disabled={
                    busy ||
                    !!draft ||
                    !currentCandidate ||
                    canvasPages.length + (candidate.draft?.slides.length ?? 0) >
                      30
                  }
                  onClick={() =>
                    void run(async () => {
                      const saved = await api<PresentationSnapshot>(
                        `${endpoint}/jobs/${candidate.id}/stage`,
                        {},
                        lifetime.current!.signal,
                      );
                      state.queries.setQueryData(["presentation", id], saved);
                      setCandidate(undefined);
                      await jobs.refetch();
                    })
                  }
                >
                  作为独立页稿放到画布
                </Button>
              )}
              {!candidate.canvasOnly && (
                <Button
                  className="primary"
                  disabled={busy || !!draft || !currentCandidate}
                  onClick={async () => {
                    if (
                      !candidate.slideId &&
                      !candidate.scope &&
                      document.slides.length &&
                      !(await confirm(
                        "当前放映页面将由这份方案替换，画布素材会保留。",
                      ))
                    )
                      return;
                    void run(async () => {
                      const saved = await api<PresentationSnapshot>(
                        `${endpoint}/jobs/${candidate.id}/apply`,
                        {},
                        lifetime.current!.signal,
                      );
                      state.queries.setQueryData(["presentation", id], saved);
                      setCandidate(undefined);
                      await jobs.refetch();
                    });
                  }}
                >
                  采用方案
                </Button>
              )}
            </>
          ) : null
        }
      >
        {candidate?.appliedRevision === null &&
          (draft || !currentCandidate) && (
            <Alert
              type="warning"
              title="画布已有新修改，请核对后提交新的规划。"
            />
          )}
        {candidateScope && (
          <Alert
            type="info"
            title={`修改范围 · ${candidateScope.length} 页`}
            description={document.slides
              .filter((slide) => candidateScope.includes(slide.id))
              .map((slide) => slide.title)
              .join("、")}
          />
        )}
        {proposed?.narrative && (
          <p>
            <strong>整稿主线　</strong>
            {proposed.narrative}
          </p>
        )}
        {repeatTarget && repeatedValues.length > 0 && (
          <Alert
            type="info"
            title="此页可能还有同值引用"
            description={
              <ul>
                {repeatedValues.map(({ value, mentions }) => (
                  <li key={value}>
                    {value} ·{" "}
                    {mentions
                      .map(({ label, count }) =>
                        count > 1 ? `${label}（${count} 次）` : label,
                      )
                      .join("、")}
                  </li>
                ))}
              </ul>
            }
            action={
              <Button
                disabled={
                  busy || candidate?.revision !== load.data.revision || !!draft
                }
                onClick={() => {
                  const candidateSources = candidate?.materialIds ?? [
                    ...new Set([
                      ...repeatTarget.sourceIds,
                      ...(candidate?.draft?.slides[0]?.sourceIds ?? []),
                    ]),
                  ];
                  prepareRebuild(repeatTarget, "regions", candidateSources);
                  setInstruction(`${candidate?.instruction ?? ""}
请也核对视觉稿中 ${repeatedValues.map((item) => item.value).join("、")} 的所有同值位置。只把语义、口径和统计期都相同的可见引用一起转为可编辑文字。保留字面相同但含义不同的值。`);
                  setCandidate(undefined);
                }}
              >
                把同值引用一起纳入
              </Button>
            }
          />
        )}
        {candidate?.rebuildVisual === "regions" &&
          candidate.draft?.slides.some((slide) =>
            slide.nativeRegions?.some(needsTextureRepair),
          ) && (
            <Alert
              type="info"
              title="文字位于纹理背景上。采用方案后，先修复并核对底图，再拖动或修改文字。"
            />
          )}
        {(candidate?.rebuildVisual === "check" ||
          candidate?.rebuildVisual === "proof") &&
          candidate.draft?.visualFindings && (
            <section>
              <h3>视觉稿核对结果</h3>
              {candidate.draft.visualFindings.length ? (
                <ul>
                  {candidate.draft.visualFindings.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              ) : (
                <Alert
                  type="success"
                  title="Agent 未发现与选定材料不一致的内容。"
                />
              )}
            </section>
          )}
        {proposed &&
          !candidate?.canvasOnly &&
          candidate?.rebuildVisual !== "check" && (
            <p>
              采用后的放映顺序：
              {proposed.slides
                .map((slide, index) => `${index + 1}. ${slide.title}`)
                .join(" · ")}
            </p>
          )}
        {candidate?.rebuildVisual !== "check" &&
          visibleCandidate?.map(({ slide, index }) => (
            <section key={slide.id} className="presentation-candidate">
              {candidateScope && newById.has(slide.id) ? (
                <div className="presentation-version-comparison">
                  <div>
                    <strong>当前</strong>
                    <SlidePreview
                      slide={newById.get(slide.id)!}
                      page={
                        document.slides.findIndex(
                          (item) => item.id === slide.id,
                        ) + 1
                      }
                      materials={document.materials}
                      style={document.style}
                    />
                  </div>
                  <div>
                    <strong>方案</strong>
                    <SlidePreview
                      slide={slide}
                      page={index + 1}
                      materials={document.materials}
                      style={proposed?.style}
                    />
                  </div>
                </div>
              ) : (
                <SlidePreview
                  slide={slide}
                  page={index + 1}
                  materials={document.materials}
                  style={proposed?.style}
                />
              )}
              {!!slide.expression?.gaps?.length && (
                <Alert
                  type="warning"
                  title="证据待补"
                  description={slide.expression.gaps.join("。")}
                />
              )}
              {slide.expression && !!slideEvidence(slide.expression).length && (
                <details>
                  <summary>核对本页证据</summary>
                  <ul>
                    {describeSlideEvidence(
                      slide.expression,
                      document.materials,
                    ).map((text, index) => (
                      <li key={index}>{text}</li>
                    ))}
                  </ul>
                </details>
              )}
              <details>
                <summary>查看本页完整文字</summary>
                <h3>{slide.title}</h3>
                {slide.body.map((line, lineIndex) => (
                  <p key={lineIndex}>{line}</p>
                ))}
                {slide.notes && <p>讲者备注　{slide.notes}</p>}
              </details>
            </section>
          ))}
      </Modal>
    </section>
  );
}
