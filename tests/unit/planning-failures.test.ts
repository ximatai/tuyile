import { expect, it } from "vitest";
import { PlanningCallError, type PlanningExecutionConfig } from "@tuyile/core";
import { CompatiblePlanningProvider } from "@tuyile/infrastructure";

const config: PlanningExecutionConfig = {
  mode: "openai",
  baseUrl: "https://synthetic.invalid/v1",
  apiKey: "synthetic",
  model: "test-planner",
  supportsImages: true,
  responseMode: "json_object",
  maxOutputTokens: 1024,
  maxInputCharacters: 1000,
};
const privateFailure = (code: string) =>
  Object.assign(new TypeError("PRIVATE_ERROR https://private.invalid"), {
    cause: { code },
  });
async function failure(
  fetcher: typeof fetch,
  signal = new AbortController().signal,
) {
  try {
    await new CompatiblePlanningProvider(false, fetcher).complete(
      config,
      [{ role: "user", content: "Return JSON" }],
      256,
      signal,
    );
    throw new Error("EXPECTED_FAILURE");
  } catch (error) {
    expect(error).toBeInstanceOf(PlanningCallError);
    expect(JSON.stringify(error)).not.toMatch(/PRIVATE_|private\.invalid/);
    return error as PlanningCallError;
  }
}
it.each([
  ["ENOTFOUND", "PLANNING_DNS_FAILURE"],
  ["EAI_AGAIN", "PLANNING_DNS_FAILURE"],
  ["UND_ERR_CONNECT_TIMEOUT", "PLANNING_CONNECT_TIMEOUT"],
  ["ETIMEDOUT", "PLANNING_CONNECT_TIMEOUT"],
  ["ECONNREFUSED", "PLANNING_CONNECT_REFUSED"],
  ["ECONNRESET", "PLANNING_CONNECTION_LOST"],
  ["CERT_HAS_EXPIRED", "PLANNING_TLS_FAILURE"],
  ["UND_ERR_HEADERS_TIMEOUT", "PLANNING_RESPONSE_TIMEOUT"],
  ["UNRECOGNIZED_PRIVATE_CODE", "PLANNING_TRANSPORT_FAILED"],
])(
  "classifies %s without retaining private exception data or retrying",
  async (code, diagnosticCode) => {
    let calls = 0;
    const error = await failure(async () => {
      calls++;
      throw privateFailure(code);
    });
    expect(error).toMatchObject({
      kind: "unknown",
      code: "PLANNING_RESULT_UNKNOWN",
      diagnosticCode,
    });
    expect(calls).toBe(1);
  },
);
it.each([
  ["UND_ERR_BODY_TIMEOUT", "PLANNING_RESPONSE_TIMEOUT"],
  ["ECONNRESET", "PLANNING_CONNECTION_LOST"],
  ["OTHER", "PLANNING_RESPONSE_READ_FAILED"],
])("classifies response read failure %s", async (code, diagnosticCode) => {
  const error = await failure(
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(privateFailure(code));
          },
        }),
      ),
  );
  expect(error.diagnosticCode).toBe(diagnosticCode);
});
it("distinguishes outer JSON parsing from a valid envelope with invalid content", async () => {
  expect(
    await failure(async () => new Response("PRIVATE_BODY <html>")),
  ).toMatchObject({
    code: "PLANNING_RESULT_UNKNOWN",
    diagnosticCode: "PLANNING_RESPONSE_JSON_INVALID",
  });
  const error = await failure(async () => Response.json({ choices: [] }));
  expect(error.code).toBe("PLANNING_RESPONSE_INVALID");
  expect(error.diagnosticCode).toBeUndefined();
});
it("preserves explicit HTTP rejection and interrupted-call semantics", async () => {
  const rejected = await failure(
    async () => new Response(null, { status: 429 }),
  );
  expect(rejected).toMatchObject({
    kind: "rejected",
    code: "UPSTREAM_RATE_LIMIT",
    status: 429,
  });
  expect(rejected.diagnosticCode).toBeUndefined();
  const controller = new AbortController();
  const interrupted = await failure(async () => {
    controller.abort();
    throw privateFailure("ECONNRESET");
  }, controller.signal);
  expect(interrupted.code).toBe("PLANNING_INTERRUPTED");
  expect(interrupted.diagnosticCode).toBeUndefined();
});

it.each([400, 401, 403, 404, 422, 429, 500, 503])(
  "retains HTTP %s even when response cleanup fails",
  async (status) => {
    let cancelled = false;
    const error = await failure(
      async () =>
        new Response(
          new ReadableStream({
            cancel() {
              cancelled = true;
              return Promise.reject(privateFailure("ECONNRESET"));
            },
          }),
          { status },
        ),
    );
    expect(cancelled).toBe(true);
    expect(error).toMatchObject({
      status,
      kind: status < 500 ? "rejected" : "unknown",
      code:
        status === 429 ? "UPSTREAM_RATE_LIMIT" : "PLANNING_UPSTREAM_FAILURE",
    });
    expect(error.diagnosticCode).toBeUndefined();
  },
);
it("rejects oversized responses without retaining their content", async () => {
  const error = await failure(
    async () => new Response("PRIVATE_BODY".repeat(100000)),
  );
  expect(error).toMatchObject({
    kind: "unknown",
    code: "PLANNING_RESPONSE_LIMIT",
  });
});
it("retains token evidence before rejecting invalid planning content", async () => {
  const usage: import("@tuyile/core").ModelUsage[] = [];
  const provider = new CompatiblePlanningProvider(
    false,
    async () =>
      new Response(
        JSON.stringify({
          usage: {
            prompt_tokens: 10,
            completion_tokens: 20,
            prompt_tokens_details: { cached_tokens: 2 },
          },
          choices: [],
        }),
      ),
  );
  await expect(
    provider.complete(
      config,
      [{ role: "user", content: "synthetic" }],
      256,
      new AbortController().signal,
      [],
      async (u) => {
        usage.push(u);
      },
    ),
  ).rejects.toMatchObject({ code: "PLANNING_RESPONSE_INVALID" });
  expect(usage).toEqual([
    expect.objectContaining({
      inputTokens: 10,
      outputTokens: 20,
      cachedInputTokens: 2,
    }),
  ]);
});

it("distinguishes an exhausted response with no visible text from malformed model output", async () => {
  const provider = new CompatiblePlanningProvider(false, async () =>
    Response.json({
      choices: [
        {
          finish_reason: "length",
          message: { role: "assistant", content: null, tool_calls: [] },
        },
      ],
      usage: { completion_tokens: 256, prompt_tokens: 100 },
    }),
  );
  const reply = await provider.complete(
    config,
    [{ role: "user", content: "Plan" }],
    256,
    new AbortController().signal,
  );
  expect(reply).toEqual({
    text: "",
    outputTruncated: true,
    outputTokens: 256,
    inputTokens: 100,
  });
});
