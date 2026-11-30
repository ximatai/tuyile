import { build } from "esbuild";
await build({
  entryPoints: {
    "svg/check": "scripts/svg-check.ts",
    "svg/render": "packages/infrastructure/src/svg-render-worker.ts",
    "api/main": "apps/api/src/main.ts",
    "worker/main": "apps/worker/src/main.ts",
  },
  outdir: "dist",
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  external: ["pg", "sharp", "pptxgenjs"],
});
// Bundle workspace and ESM dependencies together; keep native and CommonJS runtime dependencies explicit.
