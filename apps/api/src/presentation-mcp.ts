import {
  McpServer,
  ResourceTemplate,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  createProjectInput,
  id,
  pageOffset,
  presentationAgentInput,
  presentationImageInput,
  savePresentationInput,
  z,
  type Principal,
} from "@tuyile/contracts";
import { AppError, type CreationService } from "@tuyile/core";
import type { PgPresentations } from "@tuyile/infrastructure";

const formats = z.enum(["pptx", "pdf", "images"]);
const mediaTypes = {
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  pdf: "application/pdf",
  images: "application/zip",
};
const revision = savePresentationInput.shape.revision;
const target = { presentationId: id };
const visualInput = presentationImageInput.omit({
  textNodeIds: true,
  editSession: true,
  annotation: true,
});
const json = (value: Record<string, unknown>): CallToolResult => ({
  structuredContent: value,
  content: [{ type: "text", text: JSON.stringify(value) }],
});

function renderImage(bytes: Uint8Array): CallToolResult {
  return {
    content: [
      {
        type: "image",
        mimeType: "image/webp",
        data: Buffer.from(bytes).toString("base64"),
      },
    ],
  };
}

export function registerPresentationTools(
  server: McpServer,
  service: PgPresentations,
  creation: CreationService,
  principal: Principal,
  generation: boolean,
  origin: string,
  signal: AbortSignal,
) {
  function tool<T extends z.ZodRawShape>(
    name: string,
    description: string,
    inputSchema: T,
    run: (args: z.infer<z.ZodObject<T>>) => Promise<CallToolResult>,
  ) {
    const schema = z.object(inputSchema);
    server.registerTool(
      name,
      { description, inputSchema: schema as z.ZodType },
      async (args: unknown) => {
        try {
          return await run(schema.parse(args));
        } catch (error) {
          return {
            isError: true,
            content: [
              {
                type: "text",
                text: error instanceof AppError ? error.code : "INTERNAL_ERROR",
              },
            ],
          };
        }
      },
    );
  }
  tool(
    "list_presentations",
    "List this account's presentations. Use the ID from the workspace URL or the list.",
    { offset: pageOffset.optional() },
    async ({ offset }) => json(await service.list(principal, offset ?? 0)),
  );
  tool(
    "create_presentation",
    "Create one new presentation. Returns its web workspace URL and initial revision.",
    createProjectInput.shape,
    async ({ name }) => {
      const deck = await service.create(principal, name);
      return json({
        ...deck,
        url: new URL("/presentations/" + deck.id, origin).href,
      });
    },
  );
  tool(
    "read_presentation",
    "Read the saved materials, page IDs, slide order, layers and revision. Refresh before editing after a web handoff or conflict.",
    target,
    async ({ presentationId }) =>
      json({ ...(await service.load(principal, presentationId)) }),
  );
  tool(
    "save_presentation",
    "Save the complete document at the revision just read. Add source text, tables and image references to materials. The slides array determines playback order. Preserve unrelated pages and locked content. On conflict read the latest document and reconcile.",
    { ...target, ...savePresentationInput.shape },
    async ({ presentationId, revision, document }) => {
      return json({
        ...(await service.save(
          principal,
          presentationId,
          revision,
          document,
          true,
        )),
      });
    },
  );
  tool(
    "upload_presentation_image",
    "Upload a raster image (PNG/JPEG/WebP, up to 16 MiB) as a private asset. Place the returned assetId in an image material with its intended reference role. For larger files use the web upload and read the saved document.",
    {
      base64: z
        .base64()
        .min(4)
        .max(4 * Math.ceil((16 * 1024 * 1024) / 3)),
    },
    async ({ base64 }) => {
      const bytes = Buffer.from(base64, "base64");
      if (bytes.length > 16 * 1024 * 1024)
        throw new AppError("UPLOAD_TOO_LARGE", 413);
      const asset = await creation.upload(principal, bytes);
      return json({
        assetId: asset.id,
        width: asset.width,
        height: asset.height,
      });
    },
  );
  tool(
    "read_presentation_tasks",
    "Poll planning and image jobs. Review candidates before explicitly applying them.",
    target,
    async ({ presentationId }) =>
      json({
        jobs: await service.jobs(principal, presentationId),
        visuals: await service.visualJobs(principal, presentationId),
      }),
  );
  tool(
    "apply_presentation_plan",
    "Apply a reviewed planning candidate to the deck, or stage it on the canvas.",
    { ...target, jobId: id, canvasOnly: z.boolean().optional() },
    async ({ presentationId, jobId, canvasOnly }) =>
      json({
        ...(await service.apply(principal, presentationId, jobId, canvasOnly)),
      }),
  );
  tool(
    "apply_presentation_visual",
    "Apply a reviewed visual candidate to its own slide at the saved revision. Set acceptNewer only for an ordinary illustration reviewed against the current page after other edits. Set textureVerified only after inspecting the cleaned image.",
    {
      ...target,
      taskId: id,
      revision,
      textureVerified: z.boolean().optional(),
      acceptNewer: z.boolean().optional(),
    },
    async ({
      presentationId,
      taskId,
      revision,
      textureVerified,
      acceptNewer,
    }) =>
      json({
        ...(await service.applyVisual(
          principal,
          presentationId,
          taskId,
          revision,
          acceptNewer,
          textureVerified,
        )),
      }),
  );
  tool(
    "preview_presentation_slide",
    "View the actual composed slide at a saved revision, including native text, evidence images and editable layers.",
    { ...target, slideId: id, revision },
    async ({ presentationId, slideId, revision }) =>
      renderImage(
        await service.preview(
          principal,
          presentationId,
          { slideId },
          revision,
          signal,
        ),
      ),
  );
  tool(
    "preview_presentation_candidate",
    "View one page of an unapplied planning candidate. Page is one-based in the proposed deck, or the staged batch for canvasOnly.",
    {
      ...target,
      jobId: id,
      page: z.number().int().min(1).max(30),
      revision,
      canvasOnly: z.boolean().optional(),
    },
    async ({ presentationId, revision, ...candidate }) =>
      renderImage(
        await service.preview(
          principal,
          presentationId,
          candidate,
          revision,
          signal,
        ),
      ),
  );
  tool(
    "preview_presentation_visual",
    "Inspect the actual generated image before adopting it, including repaired texture. Use an output assetId of this presentation's completed visual task.",
    { ...target, taskId: id, assetId: id },
    async ({ presentationId, taskId, assetId }) => {
      const tasks = await service.visualJobs(principal, presentationId);
      const task = tasks.find(
        (item) => item.id === taskId && item.state === "succeeded",
      );
      if (
        !task?.outputs.some(
          (output) => output.id === assetId && !output.deleted,
        )
      )
        throw new AppError("NOT_FOUND", 404);
      const { bytes } = await creation.bytes(principal, assetId, true);
      return {
        content: [
          {
            type: "image",
            mimeType: "image/webp",
            data: Buffer.from(bytes).toString("base64"),
          },
        ],
      };
    },
  );
  if (generation) {
    tool(
      "plan_presentation",
      "Queue a metered deck plan, scoped rewrite, visual proof or conversion to editable layers. Reference selected material IDs and the current revision. Reuse requestKey on retries. Poll read_presentation_tasks.",
      { ...target, ...presentationAgentInput.shape },
      async ({ presentationId, ...input }) =>
        json({ ...(await service.submit(principal, presentationId, input)) }),
    );
    tool(
      "presentation_image_options",
      "List the available image models, dimensions, quality and quota before submitting slide images.",
      {},
      async () => {
        const usage = await creation.usage(principal);
        return json({
          models: usage.models,
          modelOptions: usage.modelOptions,
          capabilities: usage.capabilities,
          policy: usage.policy,
          available: usage.available,
        });
      },
    );
    tool(
      "generate_presentation_visual",
      "Queue a metered page image or background edit. Set visualKind to full-page for a slide draft. Supply the current background's asset ID for an edit, and selected reference asset IDs. Reuse requestKey on retries.",
      visualInput.shape,
      async (input) =>
        json({ ...(await creation.submitPresentation(principal, input)) }),
    );
  }
  const resourceBase = "tuyile://presentations/";
  server.registerResource(
    "presentation-export",
    new ResourceTemplate(
      resourceBase + "{presentationId}/{revision}/{format}",
      { list: undefined },
    ),
    { description: "Saved slide deck export for this account and revision." },
    async (uri, params) => {
      const parsed = formats.parse(params.format);
      const { bytes } = await service.export(
        principal,
        id.parse(params.presentationId),
        revision.parse(Number(params.revision)),
        parsed,
        signal,
      );
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: mediaTypes[parsed],
            blob: Buffer.from(bytes).toString("base64"),
          },
        ],
      };
    },
  );
  tool(
    "export_presentation",
    "Export a pinned revision. Fetch the resource with MCP resources/read for file bytes, or open the download URL in the signed-in web browser. images is a ZIP of ordered PNGs.",
    { ...target, revision, format: formats },
    async ({ presentationId, revision, format }) => {
      const deck = await service.load(principal, presentationId);
      if (deck.revision !== revision)
        throw new AppError("PRESENTATION_CONFLICT", 409);
      if (!deck.document.slides.length)
        throw new AppError("PRESENTATION_EMPTY", 409);
      const uri = resourceBase + presentationId + "/" + revision + "/" + format;
      const result = json({
        revision,
        uri,
        downloadUrl: new URL(
          "/api/presentations/" +
            presentationId +
            "/" +
            format +
            "?revision=" +
            revision,
          origin,
        ).href,
      });
      result.content.push({
        type: "resource_link",
        uri,
        name: deck.name + "." + (format === "images" ? "zip" : format),
        mimeType: mediaTypes[format],
      });
      return result;
    },
  );
}
