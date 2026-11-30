import {
  composeCreativePrompt,
  hasProtectedPresentationVisual,
  presentationDocument,
  needsTextureRepair,
} from "@tuyile/contracts";
import type { ToolBinding } from "@tuyile/contracts";
import type { TaskRow, OutputRow } from "./rows.js";
import type { AdmissionSnapshot } from "@tuyile/core";

import { createHash } from "node:crypto";
import { AppError, ASSET_RESERVE } from "@tuyile/core";
import type { Principal, ImageWorkInput } from "@tuyile/contracts";
import type { ExternalAgentAccess } from "@tuyile/core";
import {
  requireExternalAgentScope,
  requireProjectAssets,
} from "../external-agent.js";
import { recordExternalAgentActivity } from "../external-agent-activity.js";
import {
  fullPageVisualPrompt,
  fullPageVisualState,
} from "../presentation-visual-prompt.js";
import { PgCreationContext } from "./context.js";
export class PgTasksRepository extends PgCreationContext {
  async resolveTextSources(
    p: Principal,
    projectId: string,
    ids: string[],
    revision?: number,
  ) {
    await this.auth(this.c, p);
    const row = (
      await this.c.query(
        "SELECT d.document,coalesce(d.revision,0) AS revision FROM projects p LEFT JOIN project_documents d ON d.project_id=p.id AND d.workspace_id=p.workspace_id WHERE p.workspace_id=$1 AND p.id=$2 AND p.deleted_at IS NULL FOR UPDATE OF p",
        [p.workspaceId, projectId],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", 404);
    if (ids.length && (revision === undefined || revision !== row.revision))
      throw new AppError("TEXT_REFERENCE_CONFLICT", 409);
    const nodes = (row.document?.nodes ??
      []) as import("@tuyile/contracts").CanvasNode[];
    return ids.map((id) => {
      const node = nodes.find((n) => n.id === id && n.kind === "text");
      if (!node?.text?.trim())
        throw new AppError("TEXT_REFERENCE_UNAVAILABLE", 409);
      return { nodeId: id, title: node.label, text: node.text };
    });
  }
  async existingAdmission(
    p: Principal,
    input: ImageWorkInput,
    tool: ToolBinding,
    external?: ExternalAgentAccess,
  ) {
    const c = this.c;

    const isProject = "projectId" in input;
    if (external) {
      if (!isProject) throw new AppError("FORBIDDEN", 403);
      await requireExternalAgentScope(c, external, "images:generate");
    }
    await this.auth(c, p);
    const targetId = isProject ? input.projectId : input.presentationId;
    const target = (
      await c.query(
        isProject
          ? "SELECT id FROM projects WHERE workspace_id=$1 AND id=$2 AND deleted_at IS NULL FOR UPDATE"
          : "SELECT id,revision,document FROM presentations WHERE workspace_id=$1 AND id=$2 FOR UPDATE",
        [p.workspaceId, targetId],
      )
    ).rows[0];
    if (!target) throw new AppError("NOT_FOUND", 404);
    const hash = createHash("sha256")
      .update(JSON.stringify(input))
      .digest("hex");
    const old = (
      await c.query<TaskRow>(
        `SELECT * FROM image_tasks WHERE workspace_id=$1 AND ${isProject ? "project_id" : "presentation_id"}=$2 AND request_key=$3`,
        [p.workspaceId, targetId, input.requestKey],
      )
    ).rows[0];
    if (old) {
      if (
        old.input_hash !== hash ||
        old.auto_place !== (isProject && !external) ||
        old.tool_id !== tool.id ||
        old.tool_version !== tool.version
      )
        throw new AppError("IDEMPOTENCY_CONFLICT", 409);
      return this.dto(c, old);
    }
    if (!isProject) {
      if (target.revision !== input.revision)
        throw new AppError("PRESENTATION_CONFLICT", 409);
      if (
        input.visualKind === "full-page" &&
        input.width * 9 !== input.height * 16
      )
        throw new AppError("PRESENTATION_PAGE_ASPECT", 400);
      const saved = presentationDocument.parse(target.document);
      const slide = [...saved.slides, ...(saved.canvasPages ?? [])].find(
        (item) => item.id === input.slideId,
      );
      if (!slide) throw new AppError("NOT_FOUND", 404);
      if (
        input.repairTexture &&
        (!input.editBaseAssetId ||
          !slide.nativeRegions?.some(needsTextureRepair))
      )
        throw new AppError("PRESENTATION_PAGE_STALE", 409);
      if (input.editBaseAssetId) {
        const base = saved.materials.find(
          (item) => item.id === slide.fullPageSourceId,
        );
        if (
          input.visualKind !== "full-page" ||
          base?.kind !== "image" ||
          base.assetId !== input.editBaseAssetId ||
          input.referenceIds[0] !== base.assetId
        )
          throw new AppError("PRESENTATION_PAGE_STALE", 409);
      }
      if (slide.locked) throw new AppError("PRESENTATION_SLIDE_LOCKED", 409);
      if (input.visualKind !== "full-page" && slide.nativeRegions?.length)
        throw new AppError("PRESENTATION_LAYERED_VISUAL", 409);
      if (input.visualKind !== "full-page" && slide.chart)
        throw new AppError("PRESENTATION_CHART_VISUAL", 409);
      if (
        input.visualKind !== "full-page" &&
        hasProtectedPresentationVisual(slide)
      )
        throw new AppError("PRESENTATION_EXPRESSION_VISUAL", 409);
      const assets = new Set(
        saved.materials.flatMap((material) =>
          material.kind === "image" ? [material.assetId] : [],
        ),
      );
      if (input.referenceIds.some((id) => !assets.has(id)))
        throw new AppError("REFERENCE_UNAVAILABLE", 409);
    } else if (external) {
      await requireProjectAssets(
        c,
        p.workspaceId,
        input.projectId,
        input.referenceIds,
      );
    }
    return null;
  }
  async insert(
    p: Principal,
    input: ImageWorkInput,
    snapshot: AdmissionSnapshot,
    providerId: string,
    tool: ToolBinding,
    textSources: import("@tuyile/contracts").TextSource[] = [],
    autoPlace = true,
    submissionGroup?: string,
  ) {
    const c = this.c;
    const project = "projectId" in input ? input : undefined;
    const presentation = "presentationId" in input ? input : undefined;
    let finalPrompt = composeCreativePrompt({ ...input, textSources });
    let pageVisualSnapshot;
    if (presentation?.visualKind === "full-page") {
      const row = (
        await c.query(
          "SELECT document FROM presentations WHERE id=$1 AND workspace_id=$2",
          [presentation.presentationId, p.workspaceId],
        )
      ).rows[0];
      const document = presentationDocument.parse(row.document);
      const page = [...document.slides, ...(document.canvasPages ?? [])].find(
        (item) => item.id === presentation.slideId,
      )!;
      pageVisualSnapshot = fullPageVisualState(document, page);
      finalPrompt = fullPageVisualPrompt(
        document,
        page,
        presentation.referenceIds,
        finalPrompt,
      );
      if (finalPrompt.length > 12000)
        throw new AppError("PROMPT_TOO_LONG", 400);
    }
    const task = (
      await c.query<TaskRow>(
        "INSERT INTO image_tasks(workspace_id,project_id,user_id,execution_version,request_key,input_hash,input,policy,provider_id,day,held,storage_remaining,deadline,tool_id,tool_version,auto_place,presentation_id,presentation_slide_id,presentation_revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *",
        [
          p.workspaceId,
          project?.projectId ?? null,
          p.id,
          p.executionVersion,
          input.requestKey,
          createHash("sha256").update(JSON.stringify(input)).digest("hex"),
          JSON.stringify({
            ...input,
            textSources,
            finalPrompt,
            pageVisualSnapshot,
            submissionGroup,
          }),
          JSON.stringify(snapshot.budget.policy),
          providerId,
          snapshot.day,
          input.count,
          ASSET_RESERVE * input.count,
          new Date(this.now().getTime() + 30 * 60000),
          tool.id,
          tool.version,
          autoPlace,
          presentation?.presentationId ?? null,
          presentation?.slideId ?? null,
          presentation?.revision ?? null,
        ],
      )
    ).rows[0];
    if (project && !autoPlace)
      await recordExternalAgentActivity(c, p, project.projectId, {
        action: "image_submitted",
        taskId: task.id,
      });
    return this.dto(c, task);
  }
  async presentationJobs(p: Principal, presentationId: string) {
    await this.auth(this.c, p, false, false);
    const { rows } = await this.c.query<TaskRow>(
      "SELECT * FROM image_tasks WHERE workspace_id=$1 AND presentation_id=$2 ORDER BY created_at DESC,id LIMIT 30",
      [p.workspaceId, presentationId],
    );
    return Promise.all(rows.map((row) => this.dto(this.c, row)));
  }
  async tasks(p: Principal, projectId?: string, offset = 0) {
    const c = this.c;

    await this.auth(c, p, false, false);
    const rows = (
      await c.query<TaskRow>(
        "SELECT * FROM image_tasks WHERE workspace_id=$1 AND project_id IS NOT NULL AND ($2::uuid IS NULL OR project_id=$2) ORDER BY created_at DESC,id LIMIT 51 OFFSET $3",
        [p.workspaceId, projectId ?? null, offset],
      )
    ).rows;
    const outputs = (
      await c.query<OutputRow>(
        "SELECT a.*,o.id AS output_id FROM image_outputs o JOIN image_assets a ON a.workspace_id=o.workspace_id AND a.id=o.asset_id WHERE o.workspace_id=$1 AND o.task_id=ANY($2::uuid[]) ORDER BY o.task_id,o.ordinal",
        [p.workspaceId, rows.map((r) => r.id)],
      )
    ).rows;
    const byTask = new Map<string, OutputRow[]>();
    for (const output of outputs) {
      const group = byTask.get(output.task_id) ?? [];
      group.push(output);
      byTask.set(output.task_id, group);
    }
    const dependentIds = rows.filter((r) => r.depends_on).map((r) => r.id);
    const sources = dependentIds.length
      ? (
          await c.query<{ task_id: string; asset_id: string }>(
            "SELECT DISTINCT o.task_id,s.asset_id FROM image_outputs o JOIN image_output_sources s ON s.workspace_id=o.workspace_id AND s.output_id=o.id WHERE o.workspace_id=$1 AND o.task_id=ANY($2::uuid[]) ORDER BY o.task_id,s.asset_id",
            [p.workspaceId, dependentIds],
          )
        ).rows
      : [];
    const sourcesByTask = new Map<string, string[]>();
    for (const source of sources) {
      const group = sourcesByTask.get(source.task_id) ?? [];
      group.push(source.asset_id);
      sourcesByTask.set(source.task_id, group);
    }
    return Promise.all(
      rows.map((r) =>
        this.dto(c, r, byTask.get(r.id) ?? [], sourcesByTask.get(r.id) ?? []),
      ),
    );
  }
  async task(p: Principal, id: string, projectId?: string) {
    const c = this.c;

    await this.auth(c, p, false, false);
    const r = (
      await c.query<TaskRow>(
        "SELECT * FROM image_tasks WHERE workspace_id=$1 AND id=$2 AND project_id IS NOT NULL AND ($3::uuid IS NULL OR project_id=$3)",
        [p.workspaceId, id, projectId ?? null],
      )
    ).rows[0];
    if (!r) throw new AppError("NOT_FOUND", 404);
    return this.dto(c, r);
  }
  async recover(p: Principal, projectId: string, key: string) {
    const c = this.c;

    await this.auth(c, p, false, false);
    const r = (
      await c.query<TaskRow>(
        "SELECT * FROM image_tasks WHERE workspace_id=$1 AND project_id=$2 AND request_key=$3",
        [p.workspaceId, projectId, key],
      )
    ).rows[0];
    if (!r) throw new AppError("NOT_FOUND", 404);
    return this.dto(c, r);
  }
  async cancel(p: Principal, id: string) {
    const c = this.c;

    await this.auth(c, p);
    const t = (
      await c.query<TaskRow>(
        "SELECT * FROM image_tasks WHERE id=$1 AND workspace_id=$2 FOR UPDATE",
        [id, p.workspaceId],
      )
    ).rows[0];
    if (!t) throw new AppError("NOT_FOUND", 404);
    if (["queued", "running"].includes(t.state)) {
      await c.query(
        "UPDATE image_tasks SET cancel_requested=true WHERE id=$1",
        [id],
      );
      if (t.state === "queued") await this.finishRow(c, t, "CANCELLED", true);
    }
  }
}
