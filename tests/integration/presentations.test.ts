import { randomUUID } from "node:crypto";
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
  agent = new AgentService(fixture.creationStore, fixture.files);
  await new ExtensionService(fixture.creationStore).savePlanning(
    fixture.principal,
    planningProviderInput.parse({
      mode: "fake",
      baseUrl: "",
      model: "test-planner",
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
