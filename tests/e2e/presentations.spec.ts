import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  z,
  type ModelCatalogSnapshot,
  type PresentationSnapshot,
} from "@tuyile/contracts";
import { PDFDocument } from "pdf-lib";
import { test, expect, type Page } from "@playwright/test";
import { unzipSync, strFromU8 } from "fflate";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { loginAdmin } from "./admin-session";
import { ensureTestPlanner } from "../planner-fixture";

// The administration suite can leave the synthetic default restricted to square images.
const visualTest = test.extend<{ slideImageModel: void }>({
  slideImageModel: [
    async ({ browser, baseURL }, use) => {
      const admin = await browser.newPage({ baseURL });
      try {
        await loginAdmin(admin);
        const readCatalog = async (): Promise<ModelCatalogSnapshot> => {
          const response = await admin.request.get("/api/model-admin/catalog");
          expect(response.ok()).toBe(true);
          return response.json();
        };
        const catalog = await readCatalog();
        const entry = catalog.entries.find(
          (item) => item.kind === "image" && item.isDefault,
        );
        const sizes = entry?.image?.sizes;
        if (
          !entry ||
          !catalog.managed ||
          !sizes?.length ||
          sizes.includes("1024x576")
        )
          return await use();
        expect(
          catalog.services.find((service) => service.id === entry.serviceId)
            ?.mode,
        ).toBe("fake");
        const { csrfToken } = await (
          await admin.request.get("/api/auth/me")
        ).json();
        const publish = async (
          state: ModelCatalogSnapshot,
          sizes: string[],
        ) => {
          const response = await admin.request.post("/api/model-admin/pools", {
            headers: { Origin: baseURL!, "X-CSRF-Token": csrfToken },
            data: {
              revision: state.revision,
              entries: state.entries.map((item) =>
                item.id === entry.id
                  ? { ...item, image: { ...item.image, sizes } }
                  : item,
              ),
            },
          });
          expect(response.ok(), await response.text()).toBe(true);
        };
        await publish(catalog, [...sizes, "1024x576"]);
        try {
          await use();
        } finally {
          await publish(await readCatalog(), sizes);
        }
      } finally {
        await admin.close();
      }
    },
    { auto: true },
  ],
});

async function enrollPresentationUser(page: Page) {
  const origin = new URL(page.url()).origin;
  const admin = await (await page.request.get("/api/auth/me")).json();
  const username = `visual-${crypto.randomUUID().slice(0, 8)}`;
  const invitation = await page.request.post("/api/admin/users", {
    headers: { Origin: origin, "X-CSRF-Token": admin.csrfToken },
    data: { username },
  });
  expect(invitation.ok()).toBe(true);
  const { temporaryPassword } = await invitation.json();
  const login = (password: string) =>
    page.request.post("/api/auth/login", {
      headers: { Origin: origin },
      data: { username, password },
    });
  const enrolled = await login(temporaryPassword);
  expect(enrolled.ok()).toBe(true);
  const { csrfToken } = await enrolled.json();
  const password = `Visual-${crypto.randomUUID()}`;
  const changed = await page.request.post("/api/auth/password", {
    headers: { Origin: origin, "X-CSRF-Token": csrfToken },
    data: { currentPassword: temporaryPassword, password },
  });
  expect(changed.ok()).toBe(true);
  expect((await login(password)).ok()).toBe(true);
}

test("compose a native PPTX from the independent presentation canvas", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAdmin(page);
  await ensureTestPlanner(page, "presentation-planner");
  await page
    .getByRole("navigation", { name: "主导航" })
    .or(page.locator("aside[aria-label='主导航']"))
    .getByRole("link", { name: "演示文稿" })
    .click();
  await page.getByRole("textbox", { name: "文稿名称" }).fill("合成工具介绍");
  await page.getByRole("button", { name: "新建演示文稿" }).click();
  await expect(
    page.getByRole("heading", { name: "合成工具介绍" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "添加文案" }).click();
  const form = page.getByRole("dialog", { name: "添加文案" });
  await form.getByRole("textbox", { name: "素材名称" }).fill("README");
  await form
    .getByRole("textbox", { name: "素材正文" })
    .fill("在同一视图集中管理任务。");
  await form.getByRole("button", { name: "加入画布" }).click();
  const screenshot = await sharp({
    create: { width: 320, height: 180, channels: 3, background: "#2e78b1" },
  })
    .png()
    .toBuffer();
  await page.locator('input[type="file"]').first().setInputFiles({
    name: "产品截图.png",
    mimeType: "image/png",
    buffer: screenshot,
  });
  await expect(
    page.getByRole("checkbox", { name: "产品截图.png" }),
  ).toBeChecked();
  await page
    .getByRole("textbox", { name: "汇报目标或修改要求" })
    .fill("给新客户介绍这款软件");
  await page.getByRole("button", { name: "请 Agent 编排整稿" }).click();
  await page.getByRole("button", { name: "查看方案" }).click();
  await page.getByRole("button", { name: "采用方案" }).click();
  await expect(page.locator(".presentation-page-node")).toHaveCount(2);
  await page.reload();
  await expect(page.locator(".presentation-page-node")).toHaveCount(2);
  await page
    .locator(".presentation-page-node")
    .filter({ hasText: "主要内容" })
    .first()
    .click();
  await page.getByRole("button", { name: "交给 Agent 改" }).click();
  await page
    .getByRole("textbox", { name: "汇报目标或修改要求" })
    .fill("把任务管理页改成面向新用户");
  await page.getByRole("button", { name: "请 Agent 修改本页" }).click();
  await page
    .locator(".presentation-job")
    .filter({ hasText: "把任务管理页改成面向新用户" })
    .getByRole("button", { name: "查看方案" })
    .click();
  await page.getByRole("button", { name: "采用方案" }).click();
  await expect(page.locator(".presentation-page-node")).toHaveCount(2);
  await page.getByRole("button", { name: "前移一页" }).click();

  const rail = page.getByRole("region", { name: "整稿页序" });
  const previous = await rail
    .locator(".presentation-thumb span")
    .allTextContents();
  await rail.getByRole("button", { name: "撤销页序操作" }).click();
  await expect(rail.locator(".presentation-thumb").first()).toContainText(
    "合成工具介绍",
  );
  const reordered = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      new URL(r.url()).pathname === `/api${new URL(page.url()).pathname}` &&
      r.ok(),
  );
  await rail
    .locator(".presentation-thumb")
    .last()
    .dragTo(rail.getByRole("button", { name: "插入为第 1 页" }));
  await reordered;
  await page.reload();
  await expect(rail.locator(".presentation-thumb span")).toHaveText(previous);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出 PPTX" }).click();
  const saved = await download;
  const path = test.info().outputPath("software-introduction.pptx");
  await saved.saveAs(path);
  const files = unzipSync(await readFile(path));
  expect(strFromU8(files["ppt/slides/slide1.xml"])).toContain(
    "把任务管理页改成面向新用户",
  );
  expect(strFromU8(files["ppt/slides/slide1.xml"])).toContain("<p:pic>");
  expect(strFromU8(files["ppt/slides/slide2.xml"])).toContain("合成工具介绍");

  await page
    .locator(".presentation-page-node")
    .filter({ hasText: "合成工具介绍" })
    .first()
    .click();
  await page.getByRole("button", { name: "生成本页配图" }).click();
  const visualDialog = page.getByRole("dialog", {
    name: "为「合成工具介绍」生成配图",
  });
  await visualDialog
    .getByRole("textbox", { name: "画面需求" })
    .fill("清晰的办公插画，给左侧留白");
  await visualDialog.getByRole("button", { name: "确认生成 1 张配图" }).click();
  await page.getByRole("button", { name: "采用为本页配图" }).click();
  const cover = page
    .locator(".presentation-page-node")
    .filter({ hasText: "合成工具介绍" })
    .first();
  await expect(cover.locator(".presentation-slide-preview img")).toHaveCount(1);
  const visual = await cover
    .locator(".presentation-slide-preview img")
    .getAttribute("src");
  await page.getByRole("button", { name: "交给 Agent 改" }).click();
  await page
    .getByRole("textbox", { name: "汇报目标或修改要求" })
    .fill("封面加一句给新客户的说明");
  await page.getByRole("button", { name: "请 Agent 修改本页" }).click();
  await page
    .locator(".presentation-job")
    .filter({ hasText: "封面加一句给新客户的说明" })
    .getByRole("button", { name: "查看方案" })
    .click();
  await page.getByRole("button", { name: "采用方案" }).click();
  await expect(
    cover.locator(".presentation-slide-preview img"),
  ).toHaveAttribute("src", visual!);
  await expect(cover).toContainText("封面加一句给新客户的说明");
});

test("recovers a lost save acknowledgement and keeps conflicting edits as a copy", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAdmin(page);
  await page.goto("/presentations");
  await page.getByRole("textbox", { name: "文稿名称" }).fill("保存验证");
  await page.getByRole("button", { name: "新建演示文稿" }).click();
  await expect(page.getByRole("heading", { name: "保存验证" })).toBeVisible();
  const endpoint = new URL(`/api${new URL(page.url()).pathname}`, page.url())
    .href;
  const add = async (label: string) => {
    await page.getByRole("button", { name: "添加文案" }).click();
    const form = page.getByRole("dialog", { name: "添加文案" });
    await form.getByRole("textbox", { name: "素材名称" }).fill(label);
    await form.getByRole("textbox", { name: "素材正文" }).fill(label);
    await form.getByRole("button", { name: "加入画布" }).click();
  };
  await add("已有文案");
  let dropOnce = true;
  await page.route(endpoint, async (route) => {
    if (route.request().method() !== "POST" || !dropOnce)
      return route.continue();
    dropOnce = false;
    await route.fetch();
    await route.abort("failed");
  });
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(
    page.getByText("无法连接服务，请检查网络后重试。"),
  ).toBeVisible();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "保存", exact: true }),
  ).toBeDisabled();
  await add("本地改稿");

  const session = await (await page.request.get("/api/auth/me")).json();
  const current = await (await page.request.get(endpoint)).json();
  const remote = await page.request.post(endpoint, {
    headers: {
      Origin: new URL(page.url()).origin,
      "X-CSRF-Token": session.csrfToken,
    },
    data: {
      revision: current.revision,
      document: { ...current.document, materials: [] },
    },
  });
  expect(remote.ok()).toBe(true);
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await page.getByRole("button", { name: "将本地修改另存为副本" }).click();
  await expect(
    page.getByRole("heading", { name: "保存验证 副本" }),
  ).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "本地改稿" })).toBeChecked();
  const original = await (await page.request.get(endpoint)).json();
  expect(original.document.materials).toEqual([]);
});

test("reviews an annual brief with a source chart, locked cover, and restored history", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAdmin(page);
  await ensureTestPlanner(page, "annual-report-planner");
  await page.goto("/presentations");
  await page.getByRole("textbox", { name: "文稿名称" }).fill("年度汇报样稿");
  await page.getByRole("button", { name: "新建演示文稿" }).click();
  await page.getByRole("button", { name: "添加数据表" }).click();
  const table = page.getByRole("dialog", { name: "添加数据表" });
  await table.getByRole("textbox", { name: "数据表名称" }).fill("季度交付数");
  await table
    .getByRole("textbox", { name: "表格数据" })
    .fill("季度,交付数\n一季度,24\n二季度,38\n三季度,42\n四季度,56");
  await table.getByRole("button", { name: "加入画布" }).click();
  const instruction = page.getByRole("textbox", { name: "汇报目标或修改要求" });
  await instruction.fill("年度目标待确认，先展示已知季度交付数");
  await page.getByRole("button", { name: "请 Agent 编排整稿" }).click();
  await page.getByRole("button", { name: "查看方案" }).click();
  await page.getByRole("button", { name: "采用方案" }).click();
  await expect(page.locator(".presentation-page-node")).toHaveCount(2);
  await page
    .locator(".presentation-page-node")
    .filter({ hasText: "年度汇报样稿" })
    .first()
    .click();
  await page.getByRole("checkbox", { name: "锁定本页" }).check();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "保存", exact: true }),
  ).toBeDisabled();

  await instruction.fill("把趋势结论压缩成一句");
  await page.getByRole("button", { name: "请 Agent 编排整稿" }).click();
  await page
    .locator(".presentation-job")
    .filter({ hasText: "把趋势结论压缩成一句" })
    .getByRole("button", { name: "查看方案" })
    .click();
  await expect(page.getByText("修改范围 · 1 页")).toBeVisible();
  await page.getByRole("button", { name: "采用方案" }).click();
  await expect(
    page.locator(".presentation-page-node").filter({ hasText: "年度汇报样稿" }),
  ).toHaveCount(1);
  await expect(
    page
      .locator(".presentation-page-node")
      .filter({ hasText: "把趋势结论压缩成一句" }),
  ).toHaveCount(1);

  await page.getByRole("button", { name: "版本历史" }).click();
  const history = page.getByRole("dialog", { name: "版本历史" });
  await history.getByRole("combobox", { name: "选择历史版本" }).click();
  await page.getByRole("option", { name: /版本 3 ·/ }).click();
  await history.getByRole("button", { name: "恢复为新版本" }).click();
  await page.getByRole("button", { name: "确认", exact: true }).click();
  await expect(
    page
      .locator(".presentation-page-node")
      .filter({ hasText: "年度目标待确认" }),
  ).toHaveCount(1);
  await history.getByRole("button", { name: "关闭", exact: true }).click();
  await expect(history).toBeHidden();

  await page.getByRole("button", { name: "导出 PPTX" }).click();
  const preflight = page.getByRole("dialog", { name: "交付检查" });
  await expect(preflight.getByText(/仍有待确认内容/)).toBeVisible();
  const download = page.waitForEvent("download");
  await preflight.getByRole("button", { name: "下载可编辑 PPTX" }).click();
  const output = test.info().outputPath("annual-summary.pptx");
  await (await download).saveAs(output);
  const files = unzipSync(await readFile(output));
  expect(strFromU8(files["ppt/charts/chart1.xml"])).toContain("<c:v>56</c:v>");
  expect(Object.keys(files)).toContain(
    "ppt/embeddings/Microsoft_Excel_Worksheet1.xlsx",
  );
});

test("takes a rendered issue into the single-page candidate flow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAdmin(page);
  await ensureTestPlanner(page, "render-review-planner");
  const session = await (await page.request.get("/api/auth/me")).json();
  const headers = {
    Origin: new URL(page.url()).origin,
    "X-CSRF-Token": session.csrfToken,
  };
  const created = await page.request.post("/api/presentations", {
    headers,
    data: { name: "单页渲染检查" },
  });
  expect(created.ok()).toBe(true);
  const deck = await created.json();
  const cover = {
    id: crypto.randomUUID(),
    title: "固定封面",
    layout: "cover",
    body: [],
    sourceIds: [],
    locked: true,
    x: 0,
    y: 0,
  };
  const sourceId = crypto.randomUUID();
  const crowded = {
    id: crypto.randomUUID(),
    title: "积压说明",
    layout: "text",
    body: Array.from({ length: 6 }, () => "这里放了需要压缩的内容".repeat(20)),
    sourceIds: [sourceId],
    x: 340,
    y: 0,
    expression: {
      purpose: "explain",
      evidence: [],
      focus: { kind: "metrics", cells: [{ sourceId, row: 1, column: 1 }] },
    },
  };
  const saved = await page.request.post(`/api/presentations/${deck.id}`, {
    headers,
    data: {
      revision: deck.revision,
      document: {
        schemaVersion: 1,
        slides: [cover, crowded],
        materials: [
          {
            id: sourceId,
            kind: "data",
            label: "积压表",
            rows: [
              ["班次", "积压"],
              ["夜班", "12"],
            ],
            x: 0,
            y: 260,
          },
        ],
      },
    },
  });
  expect(saved.ok()).toBe(true);
  await page.goto(`/presentations/${deck.id}`);
  await page.getByRole("button", { name: "交付检查" }).click();
  const check = page.getByRole("dialog", { name: "交付检查" });
  await check.getByRole("button", { name: "逐页检查渲染" }).click();
  await expect(check.getByText(/已检查版本 .* · 2 页/)).toBeVisible();
  await expect(check.getByText(/文字超出渲染框/)).toBeVisible();
  await check.getByRole("button", { name: "准备改第 2 页" }).click();
  await expect(
    page.getByRole("checkbox", { name: "让 Agent 检查本页渲染图" }),
  ).toBeChecked();
  await expect(
    page.getByRole("textbox", { name: "汇报目标或修改要求" }),
  ).toHaveValue(/文字超出渲染框/);
  await page.getByRole("combobox", { name: "修改范围", exact: true }).click();
  await page
    .locator(".ant-select-dropdown:visible")
    .getByText("整份演示文稿", { exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "请 Agent 编排整稿" }),
  ).toBeDisabled();
  await expect(page.getByText(/渲染返工只适用于报告中的页面/)).toBeVisible();
  await page.getByRole("combobox", { name: "修改范围", exact: true }).click();
  await page
    .locator(".ant-select-dropdown:visible")
    .getByText("2. 积压说明", { exact: true })
    .click();
  const request = page.waitForRequest(
    (item) =>
      item.method() === "POST" &&
      item.url().endsWith(`/presentations/${deck.id}/jobs`),
  );
  await page.getByRole("button", { name: "请 Agent 修改本页" }).click();
  expect((await request).postDataJSON()).toMatchObject({
    slideId: crowded.id,
    reviewSlide: true,
    materialIds: [sourceId],
  });
  await expect(
    page.getByRole("checkbox", { name: "让 Agent 检查本页渲染图" }),
  ).not.toBeChecked();
  await page.getByRole("button", { name: "查看方案" }).click();
  await page.getByRole("button", { name: "采用方案" }).click();
  await expect(
    page.locator(".presentation-page-node").filter({ hasText: "固定封面" }),
  ).toHaveCount(1);
  await page.getByRole("button", { name: "交付检查" }).click();
  await expect(check.getByText("文稿已有改动，请重新检查。")).toBeVisible();
  await check.getByRole("button", { name: "逐页检查渲染" }).click();
  await expect(
    check.getByText("服务端预览未发现文字截断或明显缩小"),
  ).toBeVisible();
});

visualTest(
  "generates visual drafts for a deck and adopts a native rebuild for just one page",
  async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginAdmin(page);
    await ensureTestPlanner(page, "image-first-planner");
    await enrollPresentationUser(page);
    await page.goto("/presentations");
    await page.getByRole("textbox", { name: "文稿名称" }).fill("视觉稿交付");
    await page.getByRole("button", { name: "新建演示文稿" }).click();
    await page
      .getByRole("textbox", { name: "汇报目标或修改要求" })
      .fill("两页合成文稿");
    await page.getByRole("button", { name: "请 Agent 编排整稿" }).click();
    await page.getByRole("button", { name: "查看方案" }).click();
    await page.getByRole("button", { name: "采用方案" }).click();

    await page.getByRole("button", { name: "生成整稿视觉页" }).click();
    const visual = page.getByRole("dialog", { name: "生成 2 页视觉稿" });
    const direction = "含中文的整页视觉要求。".repeat(150);
    await visual.getByRole("textbox", { name: "画面需求" }).fill(direction);
    const admission = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/visuals/batch"),
    );
    await visual.getByRole("button", { name: "确认生成 2 页视觉稿" }).click();
    const accepted = await admission;
    expect(accepted.status(), await accepted.text()).toBe(202);
    expect(accepted.request().postDataJSON()).toMatchObject({
      prompt: direction,
      pages: expect.any(Array),
    });
    expect(accepted.request().postDataJSON().pages).toHaveLength(2);
    const results = page.getByRole("button", { name: "采用为整页视觉稿" });
    await expect(results).toHaveCount(2);
    await results.first().click();
    await results.first().click();
    const cards = page.locator(".presentation-page-node");
    await expect(cards.locator("img")).toHaveCount(2);
    await page.getByRole("button", { name: "导出 PPTX", exact: true }).click();
    const ready = page.waitForEvent("download");
    await page.getByRole("button", { name: "下载 PPTX" }).click();
    const saved = await ready;
    const path = test.info().outputPath("image-first.pptx");
    await saved.saveAs(path);
    const contents = unzipSync(await readFile(path));
    for (const i of [1, 2])
      expect(strFromU8(contents[`ppt/slides/slide${i}.xml`])).toContain(
        "<p:pic>",
      );
    await page.getByRole("button", { name: "关闭", exact: true }).click();

    const target = cards.filter({ hasText: "主要内容" });
    await target.click();
    await page.getByRole("button", { name: "基于当前视觉稿改图" }).click();
    const revise = page.getByRole("dialog");
    await revise
      .getByRole("textbox", { name: "画面需求" })
      .fill("保留当前构图，加深背景");
    const sent = page.waitForRequest(
      (r) => r.url().endsWith("/visuals") && r.method() === "POST",
    );
    await revise.getByRole("button", { name: "确认生成 1 页视觉稿" }).click();
    const edit = (await sent).postDataJSON();
    expect(edit.editBaseAssetId).toBe(edit.referenceIds[0]);
    await page
      .getByRole("button", { name: "采用为整页视觉稿", exact: true })
      .click();
    const film = page.getByRole("region", { name: "整稿页序" });
    const sample = film.locator(".presentation-thumb").last();
    const other = film.locator(".presentation-thumb").first();
    await sample.click();
    const frame = await page.locator(".presentation-selection").boundingBox();
    expect(frame).toBeTruthy();
    await page.mouse.move(
      frame!.x + frame!.width * 0.44,
      frame!.y + frame!.height * 0.42,
    );
    await page.mouse.down();
    await page.mouse.move(
      frame!.x + frame!.width * 0.1,
      frame!.y + frame!.height * 0.24,
      { steps: 6 },
    );
    await page.mouse.up();
    const agentText = page.getByRole("textbox", { name: "汇报目标或修改要求" });
    await agentText.fill("抽取指标文字图层");
    const req = page.waitForRequest(
      (r) => r.url().endsWith("/jobs") && r.method() === "POST",
    );
    await page.getByRole("button", { name: "请 Agent 修改本页" }).click();
    const body = (await req).postDataJSON();
    expect(body).toMatchObject({
      rebuildVisual: "regions",
      selection: { w: expect.any(Number) },
    });
    expect(body.selection.x).toBeCloseTo(10, 0);
    await other.click();
    await agentText.fill("另一页未提交的输入");
    await expect(sample).toContainText("候选待审");
    await expect(other).toHaveAttribute("aria-current", "page");
    await expect(agentText).toHaveValue("另一页未提交的输入");
    await sample.click();
    await page
      .locator(".presentation-job")
      .filter({ hasText: "抽取指标文字图层" })
      .getByRole("button", { name: "查看方案" })
      .click();
    await page.getByRole("button", { name: "采用方案" }).click();
    const docUrl = new URL("/api" + new URL(page.url()).pathname, page.url())
      .href;
    let drop = true;
    await page.route(docUrl, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      if (route.request().postData()?.includes("需修订")) {
        return route.fulfill({
          status: 400,
          json: { error: { code: "INVALID_INPUT" } },
        });
      }
      if (!drop) return route.continue();
      drop = false;
      await route.fetch();
      await route.abort("failed");
    });
    await expect(page.getByRole("button", { name: "返回画布" })).toBeEnabled();
    await page.getByRole("textbox", { name: "图层文字" }).fill("回执前修订");
    await expect(
      page.getByText("无法连接服务，请检查网络后重试。"),
    ).toBeVisible();
    const rejected = page.waitForResponse(
      (r) => r.url() === docUrl && r.status() === 400,
    );
    await page.getByRole("textbox", { name: "图层文字" }).fill("需修订");
    await other.click();
    await rejected;
    await expect(page.getByRole("textbox", { name: "图层文字" })).toHaveValue(
      "需修订",
    );
    await page.getByRole("textbox", { name: "图层文字" }).fill("分屏修订");
    await other.click();
    await expect(agentText).toHaveValue("另一页未提交的输入");
    await sample.click();
    await expect(page.getByRole("textbox", { name: "图层文字" })).toHaveValue(
      "分屏修订",
    );
    await page.getByRole("button", { name: "返回画布" }).click();
    await page.getByRole("button", { name: "编排本页图层" }).click();
    const layers = page.getByRole("dialog", { name: "编排本页图层" });
    await layers.getByRole("textbox", { name: "图层文字" }).fill("审定指标");
    const layerHandle = layers.getByRole("button", { name: "移动图层 1" });
    await layerHandle.hover();
    const handle = await layerHandle.boundingBox();
    expect(handle).toBeTruthy();
    await page.mouse.move(handle!.x + 10, handle!.y + 10);
    await page.mouse.down();
    await page.mouse.move(handle!.x + 46, handle!.y + 10, { steps: 4 });
    await page.mouse.up();
    const left = layers.getByRole("spinbutton", { name: "左边距" });
    expect(Number(await left.inputValue())).toBeGreaterThan(10);
    await left.fill("28");
    await layers.getByRole("button", { name: "应用图层修改" }).click();
    await page
      .getByRole("button", { name: "交给 Agent 改", exact: true })
      .click();
    await page
      .getByRole("textbox", { name: "汇报目标或修改要求" })
      .fill("复用我修改的指标位置");
    await page.getByRole("button", { name: "请 Agent 修改本页" }).click();
    await page
      .locator(".presentation-job")
      .filter({ hasText: "复用我修改的指标位置" })
      .getByRole("button", { name: "查看方案" })
      .click();
    await page.getByRole("button", { name: "采用方案" }).click();
    await page.getByRole("button", { name: "导出 PPTX", exact: true }).click();
    const delivery = page.getByRole("dialog", { name: "交付检查" });
    const revisions = new Set<string>();
    for (const [button, ext] of [
      ["下载 PPTX", "pptx"],
      ["下载 PDF", "pdf"],
      ["下载逐页 PNG", "zip"],
    ]) {
      const request = page.waitForRequest((r) =>
        /\/(pptx|images|pdf)\?revision=\d+$/.test(r.url()),
      );
      const ready = page.waitForEvent("download");
      await page
        .getByRole("button", { name: new RegExp(button + "$") })
        .click();
      revisions.add(
        new URL((await request).url()).searchParams.get("revision")!,
      );
      const file = test.info().outputPath("layered." + ext);
      await (await ready).saveAs(file);
      const bytes = await readFile(file);
      if (ext === "pdf") {
        const pdf = await PDFDocument.load(bytes);
        expect(pdf.getPages().map((p) => p.getSize())).toEqual(
          Array(2).fill({ width: 960, height: 540 }),
        );
      } else if (ext === "pptx")
        expect(strFromU8(unzipSync(bytes)["ppt/slides/slide2.xml"])).toContain(
          "审定指标",
        );
      else {
        const pages = unzipSync(bytes);
        expect(Object.keys(pages)).toEqual(["slide-01.png", "slide-02.png"]);
        expect(await sharp(pages["slide-02.png"]).metadata()).toMatchObject({
          width: 1920,
          height: 1080,
        });
      }
    }
    expect(revisions.size).toBe(1);
    await delivery.getByRole("button", { name: "关闭", exact: true }).click();
    await page.getByRole("button", { name: "核对本页视觉稿" }).click();
    await page.getByRole("button", { name: "请 Agent 核对本页" }).click();
    await page
      .locator(".presentation-job")
      .filter({ hasText: "核对视觉稿中的文字" })
      .getByRole("button", { name: "查看方案" })
      .click();
    await expect(page.getByText("合成页面仅用于验证核对流程。")).toBeVisible();
    await expect(page.getByRole("button", { name: "采用方案" })).toHaveCount(0);
    await page.getByRole("button", { name: "关闭", exact: true }).click();
    await page
      .getByRole("button", { name: "转为可编辑页面", exact: true })
      .click();
    await page.getByRole("button", { name: "请 Agent 修改本页" }).click();
    const candidate = page
      .locator(".presentation-job")
      .filter({ hasText: "参考整页视觉稿" });
    await candidate.getByRole("button", { name: "查看方案" }).click();
    await page.getByRole("button", { name: "采用方案" }).click();
    await expect(cards.locator("img")).toHaveCount(1);
    await expect(target.locator("img")).toHaveCount(0);
  },
);

test("inserts an independent page draft and saves undo without removing the source", async ({
  page,
}) => {
  await loginAdmin(page);
  await page.goto("/presentations");
  await page.getByRole("textbox", { name: "文稿名称" }).fill("组稿验收");
  await page.getByRole("button", { name: "新建演示文稿" }).click();
  const strip = page.getByRole("region", { name: "整稿页序" });
  const buffer = await sharp({
    create: { width: 320, height: 180, channels: 3, background: "#325574" },
  })
    .png()
    .toBuffer();
  await page
    .locator("input[type=file]")
    .last()
    .setInputFiles({ name: "样张.png", mimeType: "image/png", buffer });
  await page.getByRole("button", { name: "加入整稿…" }).click();
  await strip.getByRole("button", { name: "插入为第 1 页" }).click();
  await expect(strip.locator(".presentation-thumb")).toHaveCount(1);
  await strip.getByRole("button", { name: "撤销页序操作" }).click();
  await expect(strip.locator(".presentation-thumb")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "加入整稿…" })).toBeEnabled();
  await page.reload();
  await expect(page.getByRole("button", { name: "加入整稿…" })).toBeVisible();
  await expect(strip.locator(".presentation-thumb")).toHaveCount(0);
  await page.getByRole("button", { name: "加入整稿…" }).click();
  await strip.getByRole("button", { name: "插入为第 1 页" }).click();
  await page.getByRole("button", { name: "预览整稿" }).click();
  const preview = page.getByRole("dialog", { name: /整稿预览/ });
  await expect(preview.locator("figcaption")).toContainText("样张.png");
  const endpoint = "/api" + new URL(page.url()).pathname;
  const snap = await (await page.request.get(endpoint)).json();
  const session = await (await page.request.get("/api/auth/me")).json();
  expect(
    (
      await page.request.post(endpoint, {
        headers: {
          Origin: new URL(page.url()).origin,
          "X-CSRF-Token": session.csrfToken,
        },
        data: {
          revision: snap.revision,
          document: { ...snap.document, narrative: "更新后的主线" },
        },
      })
    ).ok(),
  ).toBe(true);
  await preview.getByRole("button", { name: "导出PPTX" }).click();
  await expect(
    page.getByText("文稿已有新版，请重新预览后导出。"),
  ).toBeVisible();
});

visualTest(
  "renders a planned canvas page before it enters the deck",
  async ({ page }) => {
    await loginAdmin(page);
    await ensureTestPlanner(page, "canvas-page-planner");
    await enrollPresentationUser(page);
    await page.goto("/presentations");
    await page.getByRole("textbox", { name: "文稿名称" }).fill("画布先行");
    await page.getByRole("button", { name: "新建演示文稿" }).click();
    await page
      .getByRole("textbox", { name: "汇报目标或修改要求" })
      .fill("把概览和联审顺序各组织成一页。");
    await page.getByRole("button", { name: "请 Agent 编排整稿" }).click();
    await page.getByRole("button", { name: "查看方案" }).click();
    await page.getByRole("button", { name: "作为独立页稿放到画布" }).click();
    const drafts = page.locator(".presentation-canvas-page");
    const strip = page.getByRole("region", { name: "整稿页序" });
    await expect(drafts).toHaveCount(2);
    await expect(strip.locator(".presentation-thumb")).toHaveCount(0);
    await drafts.first().getByRole("button", { name: "生成视觉稿" }).click();
    const creating = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/visuals"),
    );
    await page.getByRole("button", { name: "确认生成 1 页视觉稿" }).click();
    const submitted = await creating;
    expect(submitted.status(), await submitted.text()).toBe(202);
    await page.getByRole("button", { name: "采用为整页视觉稿" }).click();
    await expect(
      drafts.first().locator(".presentation-slide-preview img"),
    ).toHaveCount(1);
    await page.reload();
    await expect(drafts).toHaveCount(2);
    await expect(strip.locator(".presentation-thumb")).toHaveCount(0);
    await drafts
      .first()
      .getByRole("button", { name: "加入整稿…" })
      .dragTo(strip.getByRole("button", { name: "插入为第 1 页" }));
    await expect(drafts).toHaveCount(1);
    await expect(strip.locator(".presentation-thumb img")).toHaveCount(1);
    await page.getByRole("button", { name: "预览整稿" }).click();
    const preview = page.getByRole("dialog");
    await expect(preview.locator("figure")).toHaveCount(1);
    const download = page.waitForEvent("download");
    await preview.getByRole("button", { name: "导出PPTX" }).click();
    const file = test.info().outputPath("canvas-selected.pptx");
    await (await download).saveAs(file);
    expect(
      Object.keys(unzipSync(await readFile(file))).filter((n) =>
        /^ppt\/slides\/slide\d+\.xml$/.test(n),
      ),
    ).toHaveLength(1);
    await page.keyboard.press("Escape");
    await strip.locator(".presentation-thumb").first().click();
    await page.getByText("页面设置", { exact: true }).click();
    await page.getByRole("button", { name: "移回画布" }).click();
    await expect(drafts).toHaveCount(2);
    await strip.getByRole("button", { name: "撤销页序操作" }).click();
    await expect(strip.locator(".presentation-thumb img")).toHaveCount(1);
    const endpoint = "/api" + new URL(page.url()).pathname;
    const headers = {
      Origin: new URL(page.url()).origin,
      "X-CSRF-Token": (await (await page.request.get("/api/auth/me")).json())
        .csrfToken,
    };
    const [job] = (await (await page.request.get(endpoint + "/jobs")).json())
      .jobs;
    expect(
      (
        await page.request.post(endpoint + "/jobs/" + job.id + "/stage", {
          headers,
          data: {},
        })
      ).ok(),
    ).toBe(true);
    expect(
      (
        await page.request.post(endpoint + "/jobs/" + job.id + "/apply", {
          headers,
          data: {},
        })
      ).status(),
    ).toBe(409);
    const snap = await (await page.request.get(endpoint)).json();
    expect(
      (
        await page.request.post(endpoint, {
          headers,
          data: {
            revision: snap.revision,
            document: {
              ...snap.document,
              slides: snap.document.slides.map((s: { id: string }) => ({
                ...s,
                locked: true,
              })),
            },
          },
        })
      ).ok(),
    ).toBe(true);
    const created = await page.request.post(endpoint + "/jobs", {
      headers,
      data: {
        revision: snap.revision + 1,
        canvasOnly: true,
        requestKey: crypto.randomUUID(),
        instruction: "再做一组独立页稿",
        materialIds: [],
      },
    });
    expect(created.ok()).toBe(true);
    const planned = await created.json();
    await expect
      .poll(
        async () =>
          (await (await page.request.get(endpoint + "/jobs")).json()).jobs.find(
            (j: { id: string }) => j.id === planned.id,
          )?.state,
        { timeout: 15000 },
      )
      .toBe("succeeded");
    expect(
      (
        await page.request.post(endpoint + "/jobs/" + planned.id + "/apply", {
          headers,
          data: {},
        })
      ).status(),
    ).toBe(409);
    const staged = await page.request.post(
      endpoint + "/jobs/" + planned.id + "/stage",
      { headers, data: {} },
    );
    expect(staged.ok()).toBe(true);
    const updated = await staged.json();
    expect(updated.document.slides).toHaveLength(1);
    expect(updated.document.slides[0].locked).toBe(true);
    expect(updated.document.canvasPages.length).toBeGreaterThan(1);
  },
);

test("continues a saved web slide deck in an external MCP client", async ({
  page,
  baseURL,
}) => {
  await loginAdmin(page);
  await enrollPresentationUser(page);
  await page.goto("/presentations");
  await page.getByRole("textbox", { name: "文稿名称" }).fill("MCP 联合编排");
  await page.getByRole("button", { name: "新建演示文稿" }).click();
  await page.getByRole("button", { name: "添加文案" }).click();
  const material = page.getByRole("dialog", { name: "添加文案" });
  await material.getByRole("textbox", { name: "素材名称" }).fill("原始资料");
  await material
    .getByRole("textbox", { name: "素材正文" })
    .fill("先认领，再填写批号。");
  await material.getByRole("button", { name: "加入画布" }).click();
  await page.getByRole("button", { name: "在 Codex 中继续" }).click();
  const connect = page.getByRole("dialog", { name: "连接 Codex" });
  await connect
    .getByRole("checkbox", { name: "允许读写和导出演示文稿" })
    .check();
  await connect.getByRole("button", { name: "签发令牌并继续" }).click();
  const token = await connect.getByLabel("账号访问令牌").inputValue();
  const id = new URL(page.url()).pathname.split("/").pop()!;
  const client = new Client({ name: "tuyile-release-check", version: "1" });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL("/mcp", baseURL), {
        requestInit: { headers: { Authorization: "Bearer " + token } },
      }),
    );
    await client.callTool({ name: "check_connection", arguments: {} });
    const result = await client.callTool({
      name: "read_presentation",
      arguments: { presentationId: id },
    });
    const snapshot =
      result.structuredContent as unknown as PresentationSnapshot;
    expect(snapshot.document.materials[0].label).toBe("原始资料");
    const updated = await client.callTool({
      name: "save_presentation",
      arguments: {
        presentationId: id,
        revision: snapshot.revision,
        document: {
          ...snapshot.document,
          slides: [
            {
              id: crypto.randomUUID(),
              x: 0,
              y: 0,
              layout: "text",
              title: "交接流程",
              body: ["先认领，再填写批号。"],
              sourceIds: [snapshot.document.materials[0].id],
            },
          ],
        },
      },
    });
    expect(updated.isError).not.toBe(true);
    await page.reload();
    await expect(
      page.locator(".presentation-page-node").filter({ hasText: "交接流程" }),
    ).toBeVisible();
    const file = await client.callTool({
      name: "export_presentation",
      arguments: {
        presentationId: id,
        revision: z
          .object({ revision: z.number() })
          .parse(updated.structuredContent).revision,
        format: "pptx",
      },
    });
    const resource = await client.readResource({
      uri: z.object({ uri: z.string() }).parse(file.structuredContent).uri,
    });
    const zip = unzipSync(
      Buffer.from(
        z.object({ blob: z.string() }).parse(resource.contents[0]).blob,
        "base64",
      ),
    );
    expect(strFromU8(zip["ppt/slides/slide1.xml"])).toContain("交接流程");
  } finally {
    await client.close();
  }
});
