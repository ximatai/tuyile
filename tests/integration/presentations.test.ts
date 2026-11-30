import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { unzipSync, strFromU8 } from "fflate";
import { afterEach, beforeEach, expect, it } from "vitest";
import { AgentService, ExtensionService, PlanningExecutor } from "@tuyile/core";
import {
  planningProviderInput,
  type PresentationDocument,
} from "@tuyile/contracts";
import {
  CompatiblePlanningProvider,
  PgPresentations,
  renderPresentationPreview,
} from "@tuyile/infrastructure";
import { imageFixture } from "../creation-fixture.js";

let fixture: Awaited<ReturnType<typeof imageFixture>>;
let presentations: PgPresentations;
let agent: AgentService;
beforeEach(async () => {
  fixture = await imageFixture();
  presentations = new PgPresentations(
    fixture.pool,
    process.env.APP_MASTER_KEY!,
    true,
    fixture.files,
  );
  agent = new AgentService(
    fixture.creationStore,
    fixture.files,
    undefined,
    renderPresentationPreview,
  );
  await new ExtensionService(fixture.creationStore).savePlanning(
    fixture.principal,
    planningProviderInput.parse({
      mode: "fake",
      baseUrl: "",
      model: "test-planner",
      supportsImages: true,
    }),
  );
});
afterEach(async () => fixture?.cleanup());

it("plans independently, pins images, applies idempotently and exports editable native objects", async () => {
  const { principal, creation, png } = fixture;
  const image = await creation.upload(principal, png);
  const deck = await presentations.create(principal, "软件介绍");
  await expect(
    presentations.load({ ...principal, workspaceId: randomUUID() }, deck.id),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  const document = {
    schemaVersion: 1,
    materials: [
      {
        id: randomUUID(),
        kind: "text",
        label: "功能说明",
        text: "集中管理任务",
        x: 0,
        y: 0,
      },
      {
        id: randomUUID(),
        kind: "image",
        label: "软件截图",
        assetId: image.id,
        x: 0,
        y: 200,
      },
    ],
    slides: [],
  } satisfies PresentationDocument;
  const saved = await presentations.save(
    principal,
    deck.id,
    deck.revision,
    document,
  );
  await expect(creation.deleteAsset(principal, image.id)).rejects.toMatchObject(
    { code: "ASSET_REFERENCED" },
  );
  expect(
    await presentations.save(principal, deck.id, deck.revision, document),
  ).toEqual(saved);
  await expect(
    presentations.save(principal, deck.id, deck.revision, {
      ...document,
      materials: [],
    }),
  ).rejects.toMatchObject({ code: "PRESENTATION_CONFLICT" });
  const request = {
    revision: saved.revision,
    requestKey: randomUUID(),
    instruction: "给客户介绍怎么管理任务",
    materialIds: document.materials.map((material) => material.id),
  };
  const queued = await presentations.submit(principal, deck.id, request);
  expect((await presentations.submit(principal, deck.id, request)).id).toBe(
    queued.id,
  );
  expect(await agent.usage(principal)).toMatchObject({ held: 1, used: 0 });
  const work = await agent.claim([]);
  expect(work).toMatchObject({ id: queued.id, presentation: true });
  expect(
    JSON.parse(
      work!.messages.find((message) => message.role === "user")!.content,
    ),
  ).not.toHaveProperty("scope");
  await new PlanningExecutor(
    agent,
    new CompatiblePlanningProvider(true),
  ).execute(work!, new AbortController().signal);
  expect(await agent.usage(principal)).toMatchObject({ held: 0, used: 1 });
  expect(await agent.jobs(principal, fixture.project.id)).toEqual([]);
  const applied = await presentations.apply(principal, deck.id, queued.id);
  expect(applied.document.slides).toHaveLength(2);
  expect(
    (await presentations.apply(principal, deck.id, queued.id)).revision,
  ).toBe(applied.revision);
  const exported = await presentations.export(principal, deck.id);
  const files = unzipSync(exported.bytes);
  expect(strFromU8(files["ppt/slides/slide1.xml"])).toContain("软件介绍");
  const page = strFromU8(files["ppt/slides/slide2.xml"]);
  expect(page).not.toContain("Noto Sans CJK SC");
  expect(page).toContain('lang="zh-CN"');
  expect(page).toContain("<p:pic>");
  expect(page).toContain("集中管理任务");
  expect(strFromU8(files["ppt/notesSlides/notesSlide2.xml"])).toContain(
    "介绍资料中的重点",
  );
});

it("keeps candidate results and refuses to overwrite a newer document", async () => {
  const { principal } = fixture;
  const initial = await presentations.create(principal, "版本检查");
  const queued = await presentations.submit(principal, initial.id, {
    revision: initial.revision,
    requestKey: randomUUID(),
    instruction: "给出空白素材下的提纲",
    materialIds: [],
  });
  const next = await presentations.save(
    principal,
    initial.id,
    initial.revision,
    initial.document,
  );
  const work = await agent.claim([]);
  await new PlanningExecutor(
    agent,
    new CompatiblePlanningProvider(true),
  ).execute(work!, new AbortController().signal);
  await expect(
    presentations.apply(principal, initial.id, queued.id),
  ).rejects.toMatchObject({ code: "PRESENTATION_CONFLICT" });
  expect(
    (await presentations.jobs(principal, initial.id))[0].draft?.slides,
  ).toHaveLength(2);
  expect(await presentations.load(principal, initial.id)).toEqual(next);
});

it("rejects hallucinated source IDs before publishing a candidate and repairs once", async () => {
  const { principal } = fixture;
  const initial = await presentations.create(principal, "素材来源校验");
  const queued = await presentations.submit(principal, initial.id, {
    revision: initial.revision,
    requestKey: randomUUID(),
    instruction: "给出可独立讲解的页面",
    materialIds: [],
  });
  let calls = 0;
  const work = await agent.claim([]);
  await new PlanningExecutor(agent, {
    complete: async () => ({
      text: JSON.stringify({
        slides: [
          {
            title: "计划",
            layout: "text",
            body: [],
            sourceIds: ++calls === 1 ? [randomUUID()] : [],
          },
        ],
      }),
      inputTokens: 2,
      outputTokens: 2,
    }),
  }).execute(work!, new AbortController().signal);
  expect(calls).toBe(2);
  expect((await presentations.jobs(principal, initial.id))[0]).toMatchObject({
    id: queued.id,
    state: "succeeded",
  });
  expect(await agent.usage(principal)).toMatchObject({ held: 0, used: 1 });
});

it("binds a confirmed visual generation to one page and exposes a rendered revision to the planner", async () => {
  const { principal, creation, png } = fixture;
  const asset = await creation.upload(principal, png);
  const deck = await presentations.create(principal, "视觉演示");
  const slide = {
    id: randomUUID(),
    title: "封面",
    body: ["可编辑文字"],
    layout: "cover" as const,
    sourceIds: [],
    x: 0,
    y: 0,
  };
  const other = {
    ...slide,
    id: randomUUID(),
    title: "统一页脚",
    layout: "text" as const,
    x: 400,
  };
  const saved = await presentations.save(principal, deck.id, 0, {
    schemaVersion: 1,
    style: "forest",
    materials: [
      {
        id: randomUUID(),
        kind: "image",
        label: "页脚",
        assetId: asset.id,
        role: "footer",
        x: 0,
        y: 400,
      },
    ],
    slides: [slide, other],
  });
  const input = {
    presentationId: deck.id,
    slideId: slide.id,
    revision: saved.revision,
    requestKey: randomUUID(),
    prompt: "一张无文字的办公插图",
    model: "test-image",
    width: 256,
    height: 256,
    quality: "medium" as const,
    format: "png" as const,
    count: 1 as const,
    referenceIds: [],
  };
  const queued = await creation.submitPresentation(principal, input);
  expect((await creation.submitPresentation(principal, input)).id).toBe(
    queued.id,
  );
  expect(await creation.tasks(principal, fixture.project.id)).toEqual([]);
  await fixture.worker();
  await expect
    .poll(
      async () => (await presentations.visualJobs(principal, deck.id))[0].state,
    )
    .toBe("succeeded");
  const newer = await presentations.save(principal, deck.id, saved.revision, {
    ...saved.document,
    materials: [
      ...saved.document.materials,
      {
        id: randomUUID(),
        kind: "text",
        label: "并行编辑",
        text: "保留这条编辑",
        x: 0,
        y: 500,
      },
    ],
  });
  await expect(
    presentations.applyVisual(principal, deck.id, queued.id, newer.revision),
  ).rejects.toMatchObject({ code: "PRESENTATION_VISUAL_STALE" });
  const applied = await presentations.applyVisual(
    principal,
    deck.id,
    queued.id,
    newer.revision,
    true,
  );
  expect(
    applied.document.materials.some((item) => item.label === "并行编辑"),
  ).toBe(true);
  expect(applied.document.slides[0]).toMatchObject({
    title: slide.title,
    body: slide.body,
  });
  expect(applied.document.slides[0].imageSourceId).toBeTruthy();
  expect(applied.document.slides[1]).toEqual(other);
  expect(
    (
      await presentations.applyVisual(
        principal,
        deck.id,
        queued.id,
        saved.revision,
      )
    ).revision,
  ).toBe(applied.revision);
  const pptx = unzipSync(
    (await presentations.export(principal, deck.id)).bytes,
  );
  expect(strFromU8(pptx["ppt/slides/slide1.xml"])).toContain("<p:pic>");
  const inside = strFromU8(pptx["ppt/slides/slide2.xml"]);
  expect(inside).toContain("<p:pic>");
  expect(inside).toContain("F4FAF1");

  const decision = await presentations.submit(principal, deck.id, {
    revision: applied.revision,
    slideId: slide.id,
    materialIds: [],
    requestKey: randomUUID(),
    instruction: "检查当前页的标题位置",
    reviewSlide: true,
  });
  const work = await agent.claim([]);
  let imageTypes: string[] = [];
  await new PlanningExecutor(agent, {
    complete: async (_config, _messages, _budget, _signal, images = []) => {
      imageTypes = images.map((image) => image.assetId);
      expect(images[0].bytes.length).toBeGreaterThan(100);
      return {
        text: JSON.stringify({
          slides: [
            { layout: "cover", title: "检查后标题", body: [], sourceIds: [] },
          ],
        }),
        inputTokens: 2,
        outputTokens: 2,
      };
    },
  }).execute(work!, new AbortController().signal);
  expect(imageTypes).toEqual(["current-page-render"]);
  expect((await presentations.jobs(principal, deck.id))[0]).toMatchObject({
    state: "succeeded",
    id: decision.id,
  });
});

it("scopes edits around locked pages, preserves source data, and restores an immutable version", async () => {
  const { principal } = fixture;
  const sourceId = randomUUID();
  const chartPage = {
    id: randomUUID(),
    title: "年度关键指标",
    layout: "chart-right" as const,
    x: 400,
    y: 0,
    body: ["年度目标待确认"],
    sourceIds: [sourceId],
    chart: {
      type: "line" as const,
      sourceId,
      labelColumn: 0,
      valueColumns: [1],
    },
  };
  const cover = {
    id: randomUUID(),
    title: "年度总结",
    layout: "cover" as const,
    x: 400,
    y: 200,
    body: [],
    sourceIds: [],
    locked: true,
  };
  const details = {
    id: randomUUID(),
    title: "后续行动",
    layout: "text" as const,
    x: 400,
    y: 400,
    body: ["保留输入"],
    sourceIds: [],
  };
  const deck = await presentations.create(principal, "年度业务复盘");
  const original = await presentations.save(principal, deck.id, deck.revision, {
    schemaVersion: 1,
    materials: [
      {
        id: sourceId,
        label: "年度台账",
        kind: "data",
        x: 0,
        y: 0,
        rows: [
          ["季度", "交付数"],
          ["一季度", "24"],
          ["二季度", "38"],
          ["三季度", "42"],
          ["四季度", "56"],
        ],
      },
    ],
    slides: [chartPage, cover, details],
  });
  const native = unzipSync(
    (await presentations.export(principal, deck.id)).bytes,
  );
  const chartXml = strFromU8(native["ppt/charts/chart1.xml"]);
  expect(chartXml).toContain("<c:v>38</c:v>");
  expect(chartXml).toContain('lang="zh-CN"');
  expect(
    Object.keys(native).some(
      (file) => file.startsWith("ppt/embeddings/") && file.endsWith(".xlsx"),
    ),
  ).toBe(true);

  await expect(
    presentations.submit(principal, deck.id, {
      revision: original.revision,
      requestKey: randomUUID(),
      slideId: cover.id,
      materialIds: [],
      instruction: "替换锁定封面",
    }),
  ).rejects.toMatchObject({ code: "PRESENTATION_SLIDE_LOCKED" });
  const job = await presentations.submit(principal, deck.id, {
    revision: original.revision,
    requestKey: randomUUID(),
    slideIds: [chartPage.id, details.id],
    materialIds: [sourceId],
    instruction: "合并指标和后续行动",
  });
  const work = await agent.claim([]);
  await new PlanningExecutor(
    agent,
    new CompatiblePlanningProvider(true),
  ).execute(work!, new AbortController().signal);
  const revised = await presentations.apply(principal, deck.id, job.id);
  await expect(
    presentations.export(principal, deck.id, original.revision),
  ).rejects.toMatchObject({ code: "PRESENTATION_CONFLICT" });
  expect(revised.document.slides).toHaveLength(2);
  expect(revised.document.slides[0]).toMatchObject({
    id: chartPage.id,
    body: ["合并指标和后续行动"],
    chart: { sourceId },
  });
  expect(revised.document.slides[1]).toEqual(cover);
  expect(
    await presentations.version(principal, deck.id, original.revision),
  ).toEqual(original.document);
  const restored = await presentations.restore(
    principal,
    deck.id,
    original.revision,
    revised.revision,
  );
  expect(restored.revision).toBe(revised.revision + 1);
  expect(restored.document).toEqual(original.document);
  expect(
    (
      await presentations.restore(
        principal,
        deck.id,
        original.revision,
        revised.revision,
      )
    ).revision,
  ).toBe(restored.revision);
});

it("keeps a locked slide between two scoped one-to-one edits in its original slot", async () => {
  const { principal } = fixture;
  const deck = await presentations.create(principal, "Slot protection");
  const pages = ["First", "Locked middle", "Last"].map((title, index) => ({
    id: randomUUID(),
    title,
    x: index * 400,
    y: 0,
    layout: "text" as const,
    body: ["Original"],
    sourceIds: [],
    ...(index === 1 && { locked: true }),
  }));
  const saved = await presentations.save(principal, deck.id, 0, {
    ...deck.document,
    slides: pages,
  });
  const job = await presentations.submit(principal, deck.id, {
    revision: saved.revision,
    requestKey: randomUUID(),
    slideIds: [pages[0].id, pages[2].id],
    instruction: "Polish both pages",
    materialIds: [],
  });
  const work = await agent.claim([]);
  await new PlanningExecutor(agent, {
    complete: async () => ({
      text: JSON.stringify({
        slides: [0, 2].map((index) => ({
          originId: pages[index].id,
          layout: "text",
          title: pages[index].title,
          body: ["Revised"],
          sourceIds: [],
        })),
      }),
      inputTokens: 2,
      outputTokens: 2,
    }),
  }).execute(work!, new AbortController().signal);
  const revised = await presentations.apply(principal, deck.id, job.id);
  expect(revised.document.slides.map((slide) => slide.id)).toEqual(
    pages.map((slide) => slide.id),
  );
  expect(revised.document.slides[1]).toEqual(pages[1]);
  expect(revised.document.slides[0].body).toEqual(["Revised"]);
  expect(revised.document.slides[2].body).toEqual(["Revised"]);
});

it("checks a saved render and reworks one page without touching locked neighbors", async () => {
  const { principal, creation, png } = fixture;
  const image = await creation.upload(principal, png);
  const deck = await presentations.create(principal, "逐页交付检查");
  const materialId = randomUUID();
  const target = {
    id: randomUUID(),
    title: "操作画面",
    layout: "image-right" as const,
    body: Array.from({ length: 6 }, () => "详情".repeat(120)),
    sourceIds: [materialId],
    imageSourceId: materialId,
    x: 0,
    y: 0,
  };
  const cover = {
    id: randomUUID(),
    title: "封面",
    layout: "cover" as const,
    body: ["给值班主管"],
    sourceIds: [],
    x: 400,
    y: 0,
    locked: true,
  };
  const snapshot = await presentations.save(principal, deck.id, deck.revision, {
    schemaVersion: 1,
    materials: [
      {
        id: materialId,
        kind: "image",
        label: "操作截图",
        x: 0,
        y: 0,
        assetId: image.id,
      },
    ],
    slides: [cover, target],
  });
  const report = await presentations.inspect(
    principal,
    deck.id,
    snapshot.revision,
  );
  expect(report.pages[0]).toMatchObject({
    slideId: cover.id,
    status: "rendered",
    issues: [],
  });
  expect(report.pages[1]).toMatchObject({
    status: "rendered",
    slideId: target.id,
    issues: [{ code: "text-clipped" }],
  });
  expect(await agent.usage(principal)).toMatchObject({ held: 0, used: 0 });
  await expect(
    presentations.inspect(principal, deck.id, deck.revision),
  ).rejects.toMatchObject({ code: "PRESENTATION_CONFLICT" });

  const input = {
    revision: snapshot.revision,
    slideId: target.id,
    materialIds: [materialId],
    requestKey: randomUUID(),
    instruction: "缩短因文字超出渲染框而截断的说明",
    reviewSlide: true,
  };
  await expect(
    presentations.submit(principal, deck.id, { ...input, slideId: cover.id }),
  ).rejects.toMatchObject({ code: "PRESENTATION_SLIDE_LOCKED" });
  const job = await presentations.submit(principal, deck.id, input);
  const work = await agent.claim([]);
  let reviewedPage = false;
  await new PlanningExecutor(agent, {
    complete: async (_config, messages, _budget, _signal, images = []) => {
      reviewedPage =
        messages.some((message) =>
          message.content.includes(input.instruction),
        ) &&
        images.length === 1 &&
        images[0].assetId === "current-page-render";
      return {
        text: JSON.stringify({
          slides: [
            {
              layout: "image-right",
              title: target.title,
              body: ["在队列打开异常详情。"],
              sourceIds: [materialId],
              imageSourceId: materialId,
            },
          ],
        }),
        inputTokens: 2,
        outputTokens: 2,
      };
    },
  }).execute(work!, new AbortController().signal);
  expect(reviewedPage).toBe(true);
  expect(
    (await presentations.load(principal, deck.id)).document.slides[1],
  ).toEqual(target);
  const applied = await presentations.apply(principal, deck.id, job.id);
  expect(applied.document.slides[0]).toEqual(cover);
  expect(applied.document.slides[1]).toMatchObject({
    id: target.id,
    imageSourceId: materialId,
    body: ["在队列打开异常详情。"],
  });
  expect(
    (await presentations.inspect(principal, deck.id, applied.revision))
      .pages[1],
  ).toMatchObject({ status: "rendered", issues: [] });
});

it.each(["invalid evidence", "length-limited empty reply"])(
  "recovers a %s inside the original presentation job",
  async (scenario) => {
    const { principal } = fixture;
    const deck = await presentations.create(principal, "结构化证据修复");
    const sourceId = randomUUID();
    const current = await presentations.save(
      principal,
      deck.id,
      deck.revision,
      {
        schemaVersion: 1,
        materials: [
          {
            id: sourceId,
            kind: "text",
            label: "资料",
            text: "批准小范围试点。",
            x: 0,
            y: 0,
          },
        ],
        slides: [],
      },
    );
    const job = await presentations.submit(principal, deck.id, {
      revision: current.revision,
      requestKey: randomUUID(),
      instruction: "解释试点决定。",
      materialIds: [sourceId],
    });
    const work = await agent.claim([]);
    const budgets: number[] = [];
    const repairPrompts: string[] = [];
    await new PlanningExecutor(agent, {
      complete: async (_config, messages, budget) => {
        budgets.push(budget);
        if (budgets.length > 1) repairPrompts.push(messages.at(-1)!.content);
        if (scenario === "length-limited empty reply" && budgets.length === 1)
          return {
            text: "",
            inputTokens: 2,
            outputTokens: budget,
            outputTruncated: true as const,
          };
        const quote = { kind: "quote", sourceId, quote: "批准小范围试点。" };
        return {
          text: JSON.stringify({
            slides: [
              {
                title: "批准小范围试点",
                layout: "text",
                body: [],
                sourceIds: [sourceId],
                expression: {
                  purpose: "decision",
                  evidence: Array(budgets.length === 1 ? 9 : 1).fill(quote),
                },
              },
            ],
          }),
          inputTokens: 2,
          outputTokens: 12,
        };
      },
    }).execute(work!, new AbortController().signal);
    expect(repairPrompts).toEqual([
      expect.stringMatching(
        scenario === "invalid evidence"
          ? /slides\.0\.expression\.evidence.*<=8/u
          : /上一轮达到输出上限/u,
      ),
    ]);
    expect(budgets).toHaveLength(2);
    expect(budgets[1]).toBe(
      scenario === "invalid evidence" ? budgets[0] * 2 - 12 : budgets[0],
    );
    expect((await presentations.jobs(principal, deck.id))[0]).toMatchObject({
      id: job.id,
      state: "succeeded",
    });
  },
);

it("adopts whole-page drafts and converts one region into a native source-bound chart", async () => {
  const { principal, creation } = fixture;
  const deck = await presentations.create(principal, "视觉稿与可编辑页");
  const sourceId = randomUUID();
  const coverId = randomUUID();
  const reportId = randomUUID();
  const source = {
    id: sourceId,
    x: 0,
    y: 0,
    label: "维修台账",
    kind: "data" as const,
    rows: [
      ["季度", "出库率（%）"],
      ["Q1", "92.1"],
      ["Q2", "96.4"],
    ],
  };
  const cover = {
    id: coverId,
    x: 340,
    y: 0,
    title: "维修工作汇报",
    layout: "cover" as const,
    body: ["季度复盘"],
    sourceIds: [],
  };
  const report = {
    id: reportId,
    x: 650,
    y: 0,
    title: "出库率达到96.4%",
    layout: "chart-right" as const,
    body: ["数据使用维修台账"],
    sourceIds: [sourceId],
    chart: {
      type: "line" as const,
      sourceId,
      labelColumn: 0,
      valueColumns: [1],
    },
  };
  const neighbors = Array.from({ length: 5 }, (_, index) => ({
    ...cover,
    id: randomUUID(),
    title: `附录 ${index + 1}`,
  }));
  const original = await presentations.save(principal, deck.id, deck.revision, {
    schemaVersion: 1,
    materials: [source],
    slides: [cover, report, ...neighbors],
  });
  const base = {
    presentationId: deck.id,
    slideId: reportId,
    revision: original.revision,
    requestKey: randomUUID(),
    visualKind: "full-page" as const,
    prompt: "适合委员会的整页配色",
    count: 1 as const,
    referenceIds: [],
    model: "test-image",
    width: 1024,
    height: 576,
    format: "png" as const,
    quality: "medium" as const,
  };
  await expect(
    creation.submitPresentation(principal, { ...base, height: 512 }),
  ).rejects.toMatchObject({ code: "PRESENTATION_PAGE_ASPECT" });
  const batch = [report, cover, ...neighbors].map((slide) => ({
    ...base,
    slideId: slide.id,
    requestKey: randomUUID(),
  }));
  const [draft, front, ...extra] = await creation.submitPresentationVisuals(
    principal,
    batch,
  );
  expect(extra).toHaveLength(5);
  const again = await creation.submitPresentationVisuals(principal, batch);
  expect(again.map((item) => item.id)).toEqual(
    [draft, front, ...extra].map((item) => item.id),
  );
  const competing = await creation.submitPresentation(principal, {
    ...base,
    requestKey: randomUUID(),
  });
  expect(draft.finalPrompt).toContain('"values":[92.1,96.4]');
  expect(draft.presentation?.visualKind).toBe("full-page");
  await fixture.worker();
  for (const task of [front, draft, competing])
    await expect
      .poll(
        async () =>
          (await presentations.visualJobs(principal, deck.id)).find(
            (item) => item.id === task.id,
          )?.state,
        { timeout: 10000 },
      )
      .toBe("succeeded");

  const copy = await presentations.create(principal, "独立视觉稿");
  const other = await presentations.save(
    principal,
    copy.id,
    copy.revision,
    original.document,
  );
  await creation.submitPresentationVisuals(
    principal,
    batch.map((item) => ({
      ...item,
      presentationId: other.id,
      revision: other.revision,
    })),
  );
  const groups = await fixture.pool.query<{ count: string }>(
    "SELECT count(DISTINCT input->>'submissionGroup') AS count FROM image_tasks WHERE presentation_id=ANY($1::uuid[])",
    [[deck.id, other.id]],
  );
  expect(Number(groups.rows[0].count)).toBe(2);
  const first = await presentations.applyVisual(
    principal,
    deck.id,
    front.id,
    original.revision,
  );
  const visual = await presentations.applyVisual(
    principal,
    deck.id,
    draft.id,
    first.revision,
  );
  await expect(
    presentations.applyVisual(
      principal,
      deck.id,
      competing.id,
      visual.revision,
    ),
  ).rejects.toMatchObject({ code: "PRESENTATION_PAGE_STALE" });
  expect(visual.document.slides[1]).toMatchObject(report);
  const imageSourceId = visual.document.slides[1].fullPageSourceId!;
  expect(imageSourceId).toBeTruthy();
  const before = unzipSync(
    (await presentations.export(principal, deck.id, visual.revision)).bytes,
  );
  expect(strFromU8(before["ppt/slides/slide2.xml"])).toContain("<p:pic>");
  expect(strFromU8(before["ppt/slides/slide2.xml"])).not.toContain(
    "graphicFrame",
  );
  expect(strFromU8(before["ppt/notesSlides/notesSlide2.xml"])).toContain(
    "维修台账",
  );

  const request = {
    revision: visual.revision,
    materialIds: [sourceId],
    slideId: reportId,
    requestKey: randomUUID(),
    instruction: "只把右边的趋势图变为可编辑图表。",
    rebuildVisual: "regions" as const,
    preserveVisual: false,
    reviewSlide: true,
  };
  const queued = await presentations.submit(principal, deck.id, request);
  const nativeRegions = [
    {
      kind: "chart",
      box: { x: 54, y: 32, w: 40, h: 48 },
      chart: { ...report.chart, type: "bar" },
      background: "FFFFFF",
      appearance: {
        axis: { min: 0, max: 100, step: 20 },
        unit: "percent-points",
        pointLabels: true,
        seriesColor: "113355",
        lineWidth: 2.5,
      },
    },
  ];
  const job = await agent.claim([]);
  let renderAttached = false;
  let calls = 0;
  await new PlanningExecutor(agent, {
    complete: async (_config, messages, _budget, _signal, images = []) => {
      renderAttached = images.some(
        (item) => item.assetId === "current-page-render",
      );
      expect(JSON.parse(messages[1].content).rebuildVisual).toBe("regions");
      calls++;
      if (calls > 1) expect(messages.at(-1)?.content).toContain("pointLabels");
      return {
        text: JSON.stringify({
          slides: [
            {
              ...report,
              originId: report.id,
              nativeRegions:
                calls === 1
                  ? nativeRegions.map((region) => ({
                      ...region,
                      appearance: undefined,
                    }))
                  : nativeRegions,
            },
          ],
        }),
        inputTokens: 2,
        outputTokens: 2,
      };
    },
  }).execute(job!, new AbortController().signal);
  expect(renderAttached).toBe(true);
  expect(calls).toBe(2);
  const after = await presentations.apply(principal, deck.id, queued.id);
  expect(after.document.slides[0]).toEqual(visual.document.slides[0]);
  expect(after.document.slides[1]).toMatchObject({
    ...report,
    fullPageSourceId: imageSourceId,
    nativeRegions,
  });
  const exported = unzipSync(
    (await presentations.export(principal, deck.id, after.revision)).bytes,
  );
  expect(strFromU8(exported["ppt/slides/slide2.xml"])).toContain("<p:pic>");
  expect(strFromU8(exported["ppt/slides/slide2.xml"])).toContain(
    "<p:graphicFrame>",
  );
  const chartPath = Object.keys(exported).find((name) =>
    /^ppt\/charts\/chart\d+\.xml$/u.test(name),
  )!;
  expect(chartPath).toBeTruthy();
  const chartXml = strFromU8(exported[chartPath]);
  expect(chartXml).toContain("<c:v>96.4</c:v>");
  expect(chartXml).toContain('<c:min val="0"/>');
  expect(chartXml).toContain('<c:max val="100"/>');
  expect(chartXml).toContain('<c:showVal val="1"/>');
  expect(chartXml).toContain("0.######&quot;%&quot;");
  expect(chartXml).toContain('<c:dLblPos val="inEnd"/>');

  const textRegion = {
    kind: "text",
    box: { x: 5, y: 35, w: 32, h: 20 },
    text: "保留右侧图表",
    background: "FFFFFF",
    color: "112233",
    fontSize: 22,
  };
  const textJob = await presentations.submit(principal, deck.id, {
    ...request,
    revision: after.revision,
    instruction: "把左边说明改成可编辑",
    requestKey: randomUUID(),
  });
  const secondWork = await agent.claim([]);
  await new PlanningExecutor(agent, {
    complete: async () => ({
      text: JSON.stringify({
        slides: [
          { ...report, originId: report.id, nativeRegions: [textRegion] },
        ],
      }),
      inputTokens: 2,
      outputTokens: 2,
    }),
  }).execute(secondWork!, new AbortController().signal);
  const layered = await presentations.apply(principal, deck.id, textJob.id);
  expect(layered.document.slides[1].nativeRegions).toEqual([
    ...nativeRegions,
    textRegion,
  ]);
  const queuedPage = await presentations.submit(principal, deck.id, {
    ...request,
    revision: layered.revision,
    rebuildVisual: "page",
    requestKey: randomUUID(),
  });
  const wholePageJob = await agent.claim([]);
  await new PlanningExecutor(agent, {
    complete: async () => ({
      text: JSON.stringify({ slides: [{ ...report, originId: report.id }] }),
      inputTokens: 2,
      outputTokens: 2,
    }),
  }).execute(wholePageJob!, new AbortController().signal);
  const native = await presentations.apply(principal, deck.id, queuedPage.id);
  expect(native.document.slides[0]).toEqual(after.document.slides[0]);
  expect(native.document.slides[1].fullPageSourceId).toBeUndefined();
  expect(native.document.slides[1].nativeRegions).toBeUndefined();
});

it("keeps original evidence and exact decision wording above a full-page generated background", async () => {
  const { principal, creation, png } = fixture;
  const source = await creation.upload(principal, png);
  const deck = await presentations.create(principal, "待送审");
  const decision = "拟请批准两条分拨线试点。";
  const quoteId = randomUUID(),
    imageId = randomUUID(),
    slideId = randomUUID();
  const page: PresentationDocument["slides"][number] = {
    id: slideId,
    x: 340,
    y: 0,
    title: "审批申请",
    body: [decision, `${decision}\n操作证据请看右侧。`],
    layout: "image-right",
    imageSourceId: imageId,
    sourceIds: [quoteId, imageId],
    deliveryText: { sourceId: quoteId, quote: decision },
    expression: {
      purpose: "decision",
      evidence: [{ kind: "image", sourceId: imageId, scope: "图示隔离入口。" }],
    },
  };
  const document: PresentationDocument = {
    schemaVersion: 1,
    materials: [
      {
        kind: "text",
        x: 0,
        y: 0,
        id: quoteId,
        label: "签核原文",
        text: decision,
      },
      {
        kind: "image",
        x: 0,
        y: 220,
        id: imageId,
        label: "原始工作台",
        assetId: source.id,
        role: "content",
      },
    ],
    slides: [page],
  };
  const saved = await presentations.save(
    principal,
    deck.id,
    deck.revision,
    document,
  );
  const queued = await creation.submitPresentation(principal, {
    presentationId: deck.id,
    slideId,
    revision: saved.revision,
    requestKey: randomUUID(),
    visualKind: "full-page",
    prompt: "冷链报告",
    count: 1,
    referenceIds: [],
    model: "test-image",
    width: 1024,
    height: 576,
    format: "png",
    quality: "medium",
  });
  expect(queued.finalPrompt).toContain("原始证据图的预留区域");
  expect(queued.finalPrompt).toContain("跨栏页脚");
  expect(queued.finalPrompt).not.toContain("原始工作台");
  expect(queued.finalPrompt).not.toContain("图示隔离入口。");
  expect(queued.finalPrompt).not.toContain(decision);
  expect(queued.finalPrompt).toContain("操作证据请看右侧。");
  await fixture.worker();
  await expect
    .poll(
      async () => (await presentations.visualJobs(principal, deck.id))[0].state,
    )
    .toBe("succeeded");
  const adopted = await presentations.applyVisual(
    principal,
    deck.id,
    queued.id,
    saved.revision,
  );
  expect(adopted.document.slides[0]).toMatchObject({
    imageSourceId: imageId,
    protectedVisual: true,
  });
  const archive = unzipSync(
    (await presentations.export(principal, deck.id, adopted.revision)).bytes,
  );
  const xml = strFromU8(archive["ppt/slides/slide1.xml"]);
  expect((xml.match(/<p:pic>/g) ?? []).length).toBe(2);
  expect(xml).toContain(decision);
  expect(xml).toContain("图示隔离入口。");
  expect(xml).not.toContain("已批准");
  const originalPixels = await sharp(png).removeAlpha().raw().toBuffer();
  const media = Object.entries(archive).filter(
    ([name]) => name.startsWith("ppt/media/") && name.endsWith(".png"),
  );
  const pixels = await Promise.all(
    media.map(([, bytes]) => sharp(bytes).removeAlpha().raw().toBuffer()),
  );
  expect(pixels.some((candidate) => candidate.equals(originalPixels))).toBe(
    true,
  );
});

it("unlocks textured lettering only after a verified repair to its own background", async () => {
  const { principal, creation, png } = fixture;
  const image = await creation.upload(principal, png);
  const deck = await presentations.create(principal, "清理复杂底图");
  const sourceId = randomUUID(),
    slideId = randomUUID();
  const saved = await presentations.save(principal, deck.id, deck.revision, {
    schemaVersion: 1,
    materials: [
      {
        id: sourceId,
        kind: "image",
        role: "page-draft",
        assetId: image.id,
        label: "原稿",
        x: 0,
        y: 0,
      },
    ],
    slides: [
      {
        id: slideId,
        x: 0,
        y: 0,
        title: "展签",
        layout: "text",
        body: [],
        sourceIds: [],
        fullPageSourceId: sourceId,
        nativeRegions: [
          {
            kind: "text",
            texturedBackground: true,
            box: { x: 10, y: 10, w: 30, h: 20 },
            text: "原字",
            fontSize: 40,
            color: "FFFFFF",
            background: "335599",
          },
        ],
      },
    ],
  });
  const input = {
    presentationId: deck.id,
    slideId,
    revision: saved.revision,
    requestKey: randomUUID(),
    model: "test-image",
    prompt: "重建字下纹理",
    referenceIds: [image.id],
    count: 1 as const,
    width: 1024,
    height: 576,
    format: "png" as const,
    quality: "medium" as const,
  };
  await expect(
    creation.submitPresentation(principal, input),
  ).rejects.toMatchObject({ code: "PRESENTATION_LAYERED_VISUAL" });
  const ordinary = await creation.submitPresentation(principal, {
    ...input,
    visualKind: "full-page",
  });
  const repair = await creation.submitPresentation(principal, {
    ...input,
    requestKey: randomUUID(),
    visualKind: "full-page",
    editBaseAssetId: image.id,
    repairTexture: true,
  });
  expect(repair.presentation?.repairTexture).toBe(true);
  await fixture.worker();
  for (const task of [ordinary, repair])
    await expect
      .poll(
        async () =>
          (await presentations.visualJobs(principal, deck.id)).find(
            (j) => j.id === task.id,
          )?.state,
      )
      .toBe("succeeded");
  for (const [taskId, verified] of [
    [ordinary.id, true],
    [repair.id, false],
  ] as const)
    await expect(
      presentations.applyVisual(
        principal,
        deck.id,
        taskId,
        saved.revision,
        false,
        verified,
      ),
    ).rejects.toMatchObject({ code: "PRESENTATION_TEXTURE_REVIEW" });
  const accepted = await presentations.applyVisual(
    principal,
    deck.id,
    repair.id,
    saved.revision,
    false,
    true,
  );
  expect(accepted.document.slides[0].nativeRegions?.[0].cleanBackground).toBe(
    true,
  );
});

it.each([false, true])(
  "renders a proposed localized proof correction before offering it (unresolved=%s)",
  async (unresolved) => {
    const { principal, creation, png } = fixture;
    const image = await creation.upload(principal, png);
    const deck = await presentations.create(principal, "交付核对");
    const source = randomUUID(),
      background = randomUUID(),
      slideId = randomUUID();
    const page = {
      id: slideId,
      x: 0,
      y: 0,
      title: "交接",
      layout: "text" as const,
      body: ["首次交接前"],
      sourceIds: [source],
      fullPageSourceId: background,
    };
    const saved = await presentations.save(principal, deck.id, deck.revision, {
      schemaVersion: 1,
      materials: [
        {
          id: background,
          x: 0,
          y: 0,
          kind: "image",
          assetId: image.id,
          label: "底图",
          role: "page-draft",
        },
        {
          id: source,
          x: 0,
          y: 0,
          kind: "text",
          label: "规程",
          text: "首次交接前",
        },
      ],
      slides: [page],
    });
    const input = {
      revision: saved.revision,
      requestKey: randomUUID(),
      slideId,
      instruction: "逐项核对",
      materialIds: [source],
      reviewSlide: true,
      preserveVisual: false,
      rebuildVisual: "proof" as const,
    };
    const job = await presentations.submit(principal, deck.id, input);
    const views: Uint8Array[] = [];
    await new PlanningExecutor(agent, {
      complete: async (_c, _m, _b, _s, images) => {
        expect(images?.every((image) => image.detail === "high")).toBe(true);
        views.push(
          images!.find((i) => i.assetId === "current-page-render")!.bytes,
        );
        const result =
          views.length === 1
            ? {
                visualFindings: ["时点错字"],
                slides: [
                  {
                    ...page,
                    nativeRegions: [
                      {
                        kind: "text",
                        text: "首次交接前",
                        box: { x: 12, y: 30, w: 60, h: 15 },
                        color: "111111",
                        background: "FFFFFF",
                        fontSize: 26,
                      },
                    ],
                  },
                ],
              }
            : { remaining: unresolved ? ["旧字仍可见"] : [] };
        return {
          text: JSON.stringify(result),
          inputTokens: 100,
          outputTokens: 100,
        };
      },
    }).execute((await agent.claim([]))!, new AbortController().signal);
    expect(views).toHaveLength(2);
    expect(Buffer.compare(views[0], views[1])).not.toBe(0);
    const [review] = await presentations.jobs(principal, deck.id);
    expect(review).toMatchObject({
      id: job.id,
      state: "succeeded",
      currentProof: true,
    });
    if (unresolved) {
      expect(review.draft?.visualFindings).toContain("旧字仍可见");
      await expect(
        presentations.apply(principal, deck.id, job.id),
      ).rejects.toMatchObject({ code: "PRESENTATION_DRAFT_UNAVAILABLE" });
    } else {
      const {
        rows: [stored],
      } = await fixture.pool.query(
        "SELECT input FROM planning_jobs WHERE id=$1",
        [job.id],
      );
      await fixture.pool.query(
        `UPDATE planning_jobs SET input=input || '{"proofKey":"old-policy"}'::jsonb WHERE id=$1`,
        [job.id],
      );
      await expect(
        presentations.apply(principal, deck.id, job.id),
      ).rejects.toMatchObject({
        code: "PRESENTATION_CONFLICT",
      });
      await fixture.pool.query(
        "UPDATE planning_jobs SET input=$2 WHERE id=$1",
        [job.id, stored.input],
      );
      const after = await presentations.apply(principal, deck.id, job.id);
      expect(after.document.slides[0].nativeRegions?.[0]).toMatchObject({
        text: "首次交接前",
      });
    }
  },
);
