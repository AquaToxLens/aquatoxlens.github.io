import test from "node:test";
import assert from "node:assert/strict";
import { createLookup } from "../server/external-http.mjs";

const request = {
  provider: "Test source",
  query: "test",
  url: "https://example.test/data?apiKey=private-test-key",
};

test("a bounded provider timeout is recorded without retries or credential disclosure", async () => {
  let calls = 0;
  const lookup = createLookup(
    (_url, { signal }) =>
      new Promise((resolve, reject) => {
        calls++;
        const timer = setTimeout(() => resolve(new Response("{}")), 300);
        signal.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            reject(signal.reason);
          },
          { once: true },
        );
      }),
    { env: { KOSIS_API_KEY: "private-test-key" }, spacingMs: 0 },
  );
  const result = await lookup({ ...request, timeoutMs: 10 });
  assert.equal(result.status, "error");
  assert.equal(result.error_kind, "timeout");
  assert.equal(result.timeout_ms, 10);
  assert.ok(result.duration_ms >= 0);
  assert.equal(calls, 1);
  assert.doesNotMatch(JSON.stringify(result), /private-test-key|apiKey=/);
});

test("external diagnostics distinguish HTTP, provider, malformed data and network failures", async () => {
  for (const [fetcher, kind, extra] of [
    [
      async () => new Response("denied", { status: 503 }),
      "http",
      { http_status: 503 },
    ],
    [
      async () => new Response('{"err":"20","errMsg":"private-test-key"}'),
      "provider",
      { provider_code: "20" },
    ],
    [async () => new Response("private-test-key"), "invalid_json", {}],
    [
      async () => {
        throw new Error("https://example.test/?apiKey=private-test-key");
      },
      "network",
      {},
    ],
  ]) {
    const result = await createLookup(fetcher, {
      env: { KOSIS_API_KEY: "private-test-key" },
      spacingMs: 0,
    })(request);
    assert.equal(result.error_kind, kind);
    for (const [key, value] of Object.entries(extra))
      assert.equal(result[key], value);
    assert.doesNotMatch(JSON.stringify(result), /private-test-key|apiKey=/);
  }
});

test("user cancellation remains cancellation instead of a provider outage", async () => {
  const controller = new AbortController();
  const lookup = createLookup(
    async (_url, { signal }) => {
      controller.abort(new Error("user stopped"));
      signal.throwIfAborted();
    },
    { spacingMs: 0 },
  );
  await assert.rejects(lookup(request, controller.signal), /user stopped/);
});

test("opt-in transient recovery retries once, records both attempts and reuses the successful cache", async () => {
  let calls = 0;
  const lookup = createLookup(
    async () => {
      calls++;
      return calls === 1
        ? new Response("unavailable", { status: 503 })
        : new Response('{"value":42}');
    },
    {
      env: { KOSIS_API_KEY: "private-test-key" },
      spacingMs: 0,
      retryDelayMs: 0,
    },
  );
  const result = await lookup({ ...request, retries: 10 });
  assert.equal(calls, 2);
  assert.equal(result.status, "ok");
  assert.equal(result.raw.value, 42);
  assert.equal(result.attempt_count, 2);
  assert.equal(result.retry_count, 1);
  assert.deepEqual(
    result.attempts.map((row) => row.status),
    ["error", "ok"],
  );
  assert.equal(result.attempts[0].http_status, 503);
  assert.doesNotMatch(JSON.stringify(result), /private-test-key|apiKey=/);
  const again = await lookup({ ...request, retries: 1 });
  assert.equal(again.cache_hit, true);
  assert.equal(calls, 2);
});

test("opt-in retries never repeat auth, rate-limit, data-format or normal missing results", async () => {
  for (const [status, body] of [
    [401, "denied"],
    [403, "denied"],
    [429, "slow down"],
    [200, "invalid json"],
    [200, '{"err":"20"}'],
    [404, "missing"],
  ]) {
    let calls = 0;
    const lookup = createLookup(
      async () => {
        calls++;
        return new Response(body, { status });
      },
      { spacingMs: 0, retryDelayMs: 0 },
    );
    await lookup({
      ...request,
      retries: 1,
      transform: (raw) => ({ status: raw ? "ok" : "notfound" }),
    });
    assert.equal(calls, 1, `${status}: ${body}`);
  }
});

test("persistent timeouts stop after the single opted-in retry and are not cached", async () => {
  let calls = 0;
  const lookup = createLookup(
    (_url, { signal }) =>
      new Promise((resolve, reject) => {
        calls++;
        const timer = setTimeout(() => resolve(new Response("{}")), 300);
        signal.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            reject(signal.reason);
          },
          { once: true },
        );
      }),
    { spacingMs: 0, retryDelayMs: 0 },
  );
  const result = await lookup({ ...request, timeoutMs: 5, retries: 1 });
  assert.equal(calls, 2);
  assert.equal(result.status, "error");
  assert.equal(result.error_kind, "timeout");
  assert.equal(result.retry_count, 1);
  assert.ok(result.attempts.every((row) => row.error_kind === "timeout"));
  await lookup({ ...request, timeoutMs: 5 });
  assert.equal(calls, 3);
});

test("cancelling during retry backoff prevents the second provider request", async () => {
  let calls = 0;
  const controller = new AbortController();
  const lookup = createLookup(
    async () => {
      calls++;
      setTimeout(() => controller.abort(new Error("stop retry")), 5);
      return new Response("busy", { status: 503 });
    },
    { spacingMs: 0, retryDelayMs: 100 },
  );
  await assert.rejects(
    lookup({ ...request, retries: 1 }, controller.signal),
    (error) => error.name === "AbortError" || /stop retry/.test(error.message),
  );
  assert.equal(calls, 1);
});
