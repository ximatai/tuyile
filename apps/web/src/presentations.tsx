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
  Upload,
  useConfirm,
} from "@tuyile/ui";
import {
  layoutPresentationSlide,
  presentationSize,
  type PresentationDocument,
  type PresentationJob,
  type PresentationSlide,
  type PresentationSnapshot,
  type PresentationSummary,
} from "@tuyile/contracts";
import { ApiError, client } from "./api";
import { useSessionState } from "./session-state";
import "./presentations.css";

const imageUrl = (id: string) => `/api/images/assets/${id}/preview`;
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
}: {
  slide: PresentationSlide;
  page: number;
  materials: PresentationDocument["materials"];
}) {
  const { background, elements } = layoutPresentationSlide(slide, page);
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
        if (element.kind === "text")
          return (
            <div
              key={index}
              style={{
                ...style,
                color: "#" + element.color,
                fontWeight: element.bold ? 700 : 400,
                fontSize: `${(element.fontSize / 72 / presentationSize.width) * 100}cqw`,
              }}
            >
              {element.text}
            </div>
          );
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
    queryKey: ["presentation-jobs", id],
    queryFn: ({ signal }) =>
      api<{ jobs: PresentationJob[] }>(`${endpoint}/jobs`, undefined, signal),
    refetchInterval: (query) =>
      query.state.data?.jobs.some((job) =>
        ["queued", "running"].includes(job.state),
      )
        ? 900
        : false,
  });
  const [draft, setDraft] = useState<{
    document: PresentationDocument;
    revision: number;
  }>();
  const [conflict, setConflict] = useState(false);
  const [copyToOpen, setCopyToOpen] = useState<string>();
  const [instruction, setInstruction] = useState("");
  const [target, setTarget] = useState<string>();
  const [sources, setSources] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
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
  const save = useCallback(async () => {
    const current = load.data;
    if (!current) throw new Error("文稿尚未加载。");
    if (!draft) return current;
    const saved = await api<PresentationSnapshot>(
      endpoint,
      draft,
      lifetime.current!.signal,
    );
    state.queries.setQueryData(["presentation", id], saved);
    setDraft(undefined);
    setConflict(false);
    return saved;
  }, [api, draft, endpoint, id, load.data, state]);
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
    ) ?? document.materials.map((material) => material.id);
  const activeSlide = document.slides.find((slide) => slide.id === active);
  const nodes: Node[] = [
    ...document.materials.map((material) => ({
      id: material.id,
      position: { x: material.x, y: material.y },
      style: { width: 240 },
      data: {
        label: (
          <div className="presentation-material">
            <strong>{material.label}</strong>
            {material.kind === "image" ? (
              <img src={imageUrl(material.assetId)} alt="" draggable={false} />
            ) : (
              <p>{material.text}</p>
            )}
          </div>
        ),
      },
    })),
    ...document.slides.map((slide, index) => ({
      id: slide.id,
      selected: active === slide.id,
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
            />
          </div>
        ),
      },
    })),
  ];
  const edges: Edge[] =
    activeSlide?.sourceIds.map((source) => ({
      id: `${source}-${activeSlide.id}`,
      source,
      target: activeSlide.id,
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
    change({ ...document, slides });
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
  return (
    <section className="presentation-workspace">
      <div className="presentation-workspace-toolbar">
        <Link to="/presentations">演示文稿</Link>
        <h1>{load.data.name}</h1>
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
          disabled={busy || !document.slides.length}
          onClick={() =>
            void run(async () => {
              await save();
              const response = await fetch(`/api${endpoint}/pptx`, {
                signal: lifetime.current!.signal,
                credentials: "same-origin",
              });
              if (!response.ok)
                throw new ApiError((await response.json()).error.code);
              const url = URL.createObjectURL(await response.blob());
              const anchor = window.document.createElement("a");
              anchor.href = url;
              anchor.download = `${load.data!.name}.pptx`;
              anchor.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            })
          }
        >
          导出 PPTX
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
                setDraft(undefined);
                setTarget(undefined);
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
        <div className="presentation-board">
          <div className="presentation-actions">
            <Button
              disabled={busy || document.materials.length >= 80}
              onClick={() => setMaterialDialog(true)}
            >
              添加文案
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
          </div>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            fitView
            nodesDraggable={!busy}
            nodesConnectable={false}
            deleteKeyCode={null}
            minZoom={0.15}
            onNodeClick={(_, node) => {
              if (document.slides.some((slide) => slide.id === node.id))
                setActive(node.id);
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
        <aside className="presentation-agent" aria-label="演示 Agent">
          <h2>演示 Agent</h2>
          <label htmlFor="presentation-instruction">汇报目标或修改要求</label>
          <Input.TextArea
            id="presentation-instruction"
            rows={4}
            maxLength={4000}
            value={instruction}
            onChange={(event) => setInstruction(event.target.value)}
            disabled={busy}
            placeholder="给谁讲、想讲清什么、有哪些资料需要保留？"
          />
          {document.materials.length > 0 && (
            <fieldset>
              <legend>本轮引用材料</legend>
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
                  <Button
                    type="button"
                    disabled={
                      busy ||
                      document.slides.some((slide) =>
                        slide.sourceIds.includes(item.id),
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
          )}
          <Select
            value={target ?? "all"}
            aria-label="修改范围"
            disabled={busy}
            options={[
              { value: "all", label: "整份演示文稿" },
              ...document.slides.map((slide, index) => ({
                value: slide.id,
                label: `${index + 1}. ${slide.title}`,
              })),
            ]}
            onChange={(value) => setTarget(value === "all" ? undefined : value)}
          />
          <Button
            className="primary"
            disabled={busy || !instruction.trim()}
            onClick={() =>
              void run(async () => {
                const current = await save();
                const input = {
                  revision: current.revision,
                  instruction: instruction.trim(),
                  materialIds: selectedSources,
                  slideId: target,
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
                setInstruction("");
                await jobs.refetch();
              })
            }
          >
            {target ? "请 Agent 修改本页" : "请 Agent 编排整稿"}
          </Button>
          {jobs.error && <Alert type="error" title={errorText(jobs.error)} />}
          {jobs.data?.jobs.map((job) => (
            <article className="presentation-job" key={job.id}>
              <strong>{job.instruction}</strong>
              <span>
                {
                  {
                    queued: "排队中",
                    running: "编排中",
                    succeeded:
                      job.appliedRevision === null ? "待审阅" : "已采用",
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
              <h3>{activeSlide.title}</h3>
              {activeSlide.sourceIds.length ? (
                activeSlide.sourceIds.map((id) => (
                  <div key={id} className="presentation-material-choice">
                    <span>
                      {document.materials.find((item) => item.id === id)?.label}
                    </span>
                    <Button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        change({
                          ...document,
                          slides: document.slides.map((slide) =>
                            slide.id === activeSlide.id
                              ? {
                                  ...slide,
                                  sourceIds: slide.sourceIds.filter(
                                    (sourceId) => sourceId !== id,
                                  ),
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
                  disabled={busy}
                  onClick={() => {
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
                  disabled={busy}
                  onClick={async () => {
                    if (
                      !(await confirm(`移除放映页面「${activeSlide.title}」？`))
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
                  }}
                >
                  移除页面
                </Button>
              </div>
            </section>
          )}
        </aside>
      </div>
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
          candidate?.appliedRevision === null ? (
            <Button
              className="primary"
              disabled={
                busy || !!draft || candidate.revision !== load.data.revision
              }
              onClick={async () => {
                if (
                  !candidate.slideId &&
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
          ) : null
        }
      >
        {candidate?.appliedRevision === null &&
          (draft || candidate.revision !== load.data.revision) && (
            <Alert
              type="warning"
              title="画布已有新修改，请核对后提交新的规划。"
            />
          )}
        {candidate?.draft?.slides.map((slide, index) => (
          <section key={index} className="presentation-candidate">
            <SlidePreview
              slide={{ ...slide, id: "", x: 0, y: 0 }}
              page={index + 1}
              materials={document.materials}
            />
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
