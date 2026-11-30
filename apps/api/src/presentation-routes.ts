import type { Hono } from "hono";
import {
  createProjectInput,
  id,
  pageOffset,
  presentationAgentInput,
  presentationDocument,
  presentationImageInput,
  z,
  savePresentationInput,
} from "@tuyile/contracts";
import type { CreationService } from "@tuyile/core";
import type { PgPresentations } from "@tuyile/infrastructure";
import type { ApiEnv } from "./app.js";

export function presentationRoutes(
  app: Hono<ApiEnv>,
  service: PgPresentations,
  creation: CreationService,
) {
  app.get("/api/presentations", async (c) =>
    c.json(
      await service.list(
        c.get("session").user,
        pageOffset.parse(c.req.query("offset")),
      ),
    ),
  );
  app.post("/api/presentations", async (c) => {
    const { name } = createProjectInput.parse(await c.req.json());
    return c.json(await service.create(c.get("session").user, name), 201);
  });
  app.get("/api/presentations/:id", async (c) =>
    c.json(
      await service.load(c.get("session").user, id.parse(c.req.param("id"))),
    ),
  );
  app.post("/api/presentations/:id", async (c) => {
    const { document, revision } = savePresentationInput.parse(
      await c.req.json(),
    );
    return c.json(
      await service.save(
        c.get("session").user,
        id.parse(c.req.param("id")),
        revision,
        document,
      ),
    );
  });
  app.post("/api/presentations/:id/copy", async (c) =>
    c.json(
      await service.copy(
        c.get("session").user,
        id.parse(c.req.param("id")),
        presentationDocument.parse(await c.req.json()),
      ),
      201,
    ),
  );
  app.get("/api/presentations/:id/jobs", async (c) =>
    c.json({
      jobs: await service.jobs(
        c.get("session").user,
        id.parse(c.req.param("id")),
      ),
    }),
  );
  app.post("/api/presentations/:id/jobs", async (c) =>
    c.json(
      await service.submit(
        c.get("session").user,
        id.parse(c.req.param("id")),
        presentationAgentInput.parse(await c.req.json()),
      ),
      202,
    ),
  );
  app.post("/api/presentations/:id/jobs/:jobId/apply", async (c) =>
    c.json(
      await service.apply(
        c.get("session").user,
        id.parse(c.req.param("id")),
        id.parse(c.req.param("jobId")),
      ),
    ),
  );
  app.post("/api/presentations/:id/jobs/:jobId/stage", async (c) =>
    c.json(
      await service.apply(
        c.get("session").user,
        id.parse(c.req.param("id")),
        id.parse(c.req.param("jobId")),
        true,
      ),
    ),
  );
  app.get("/api/presentations/:id/visuals", async (c) =>
    c.json({
      tasks: await service.visualJobs(
        c.get("session").user,
        id.parse(c.req.param("id")),
      ),
    }),
  );
  app.post("/api/presentations/:id/visuals", async (c) => {
    const input = presentationImageInput
      .omit({ presentationId: true })
      .parse(await c.req.json());
    return c.json(
      await creation.submitPresentation(c.get("session").user, {
        ...input,
        presentationId: id.parse(c.req.param("id")),
      }),
      202,
    );
  });
  app.post("/api/presentations/:id/visuals/batch", async (c) => {
    const { pages, ...input } = presentationImageInput
      .omit({ presentationId: true, requestKey: true, slideId: true })
      .extend({
        pages: z
          .array(z.object({ slideId: id, requestKey: id }))
          .min(1)
          .max(30),
      })
      .parse(await c.req.json());
    const presentationId = id.parse(c.req.param("id"));
    return c.json(
      {
        tasks: await creation.submitPresentationVisuals(
          c.get("session").user,
          pages.map((page) => ({ ...input, ...page, presentationId })),
        ),
      },
      202,
    );
  });
  app.post("/api/presentations/:id/visuals/:taskId/apply", async (c) => {
    const { revision, acceptNewer, textureVerified } = z
      .object({
        revision: savePresentationInput.shape.revision,
        acceptNewer: z.boolean().optional(),
        textureVerified: z.boolean().optional(),
      })
      .parse(await c.req.json());
    return c.json(
      await service.applyVisual(
        c.get("session").user,
        id.parse(c.req.param("id")),
        id.parse(c.req.param("taskId")),
        revision,
        acceptNewer,
        textureVerified,
      ),
    );
  });
  app.post("/api/presentations/:id/visuals/:taskId/cancel", async (c) => {
    z.object({})
      .strict()
      .parse(await c.req.json());
    await service.cancelVisual(
      c.get("session").user,
      id.parse(c.req.param("id")),
      id.parse(c.req.param("taskId")),
    );
    return c.json({ ok: true });
  });
  const revisionParam = z.coerce.number().int().min(0).max(2147483647);
  app.get("/api/presentations/:id/versions", async (c) =>
    c.json({
      versions: await service.versions(
        c.get("session").user,
        id.parse(c.req.param("id")),
      ),
    }),
  );
  app.get("/api/presentations/:id/versions/:revision", async (c) =>
    c.json({
      document: await service.version(
        c.get("session").user,
        id.parse(c.req.param("id")),
        revisionParam.parse(c.req.param("revision")),
      ),
    }),
  );
  app.post("/api/presentations/:id/versions/:revision/restore", async (c) => {
    const { expected } = z
      .object({ expected: savePresentationInput.shape.revision })
      .parse(await c.req.json());
    return c.json(
      await service.restore(
        c.get("session").user,
        id.parse(c.req.param("id")),
        revisionParam.parse(c.req.param("revision")),
        expected,
      ),
    );
  });
  app.post("/api/presentations/:id/versions/:revision/remove", async (c) => {
    z.object({})
      .strict()
      .parse(await c.req.json());
    await service.removeVersion(
      c.get("session").user,
      id.parse(c.req.param("id")),
      revisionParam.parse(c.req.param("revision")),
    );
    return c.json({ ok: true });
  });
  app.get("/api/presentations/:id/render-check", async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(
      await service.inspect(
        c.get("session").user,
        id.parse(c.req.param("id")),
        revisionParam.parse(c.req.query("revision")),
        c.req.raw.signal,
      ),
    );
  });
  for (const format of ["pptx", "pdf", "images"] as const)
    app.get(`/api/presentations/:id/${format}`, async (c) => {
      const ext = format === "images" ? "zip" : format;
      c.header("Cache-Control", "no-store");
      const { name, bytes } = await service.export(
        c.get("session").user,
        id.parse(c.req.param("id")),
        revisionParam.optional().parse(c.req.query("revision")),
        format,
        c.req.raw.signal,
      );
      c.header(
        "Content-Type",
        format === "pdf"
          ? "application/pdf"
          : format === "images"
            ? "application/zip"
            : "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      );
      const filename = encodeURIComponent(
        Buffer.from(name.replace(/[\\/]/g, "_"), "utf8").toString("utf8"),
      ).replace(/['()*]/g, (s) => "%" + s.charCodeAt(0).toString(16));
      c.header(
        "Content-Disposition",
        `attachment; filename="presentation.${ext}"; filename*=UTF-8''${filename}.${ext}`,
      );
      return c.body(new Uint8Array(bytes).buffer);
    });
}
