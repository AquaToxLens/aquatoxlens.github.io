import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { webcrypto } from "node:crypto";

const source = await readFile(new URL("../assets/js/client.js", import.meta.url), "utf8");

// 여러 요청·원자적 커밋·탭 간 트랜잭션 순서를 재현하는 메모리 저장소입니다.
function fakeIndexedDB({ version: initialVersion = 0 } = {}) {
  const data = new Map();
  const transactions = [];
  let active = null;
  let nextWriteFailure = null;
  let version = initialVersion;
  const connections = new Set();
  const schedule = () => {
    if (active || !transactions.length) return;
    active = transactions.shift();
    active.start();
  };
  const api = {
    data,
    get version() {
      return version;
    },
    failNextWrite(error) {
      nextWriteFailure = error;
    },
    open(_name, requestedVersion) {
      const request = {};
      queueMicrotask(() => {
        if (requestedVersion < version) {
          request.error = new DOMException(
            "A newer version exists",
            "VersionError",
          );
          request.onerror?.();
          return;
        }
        const upgrading = requestedVersion > version;
        if (upgrading) {
          for (const connection of connections)
            connection.onversionchange?.({
              oldVersion: version,
              newVersion: requestedVersion,
            });
          if (connections.size) {
            request.onblocked?.();
            return;
          }
          version = requestedVersion;
        }
        request.result = {
          objectStoreNames: { contains: () => true },
          close() {
            connections.delete(request.result);
          },
          transaction(_name, mode) {
            let working;
            let ended = false;
            const operations = [];
            const transaction = {
              abort() {
                if (ended) return;
                ended = true;
                queueMicrotask(() => {
                  transaction.onabort?.();
                  active = null;
                  schedule();
                });
              },
              start() {
                working = structuredClone(data);
                queueMicrotask(drain);
              },
            };
            const drain = () => {
              if (ended) return;
              const operation = operations.shift();
              if (!operation) {
                ended = true;
                if (mode === "readwrite") {
                  data.clear();
                  for (const [key, value] of working) data.set(key, value);
                }
                transaction.oncomplete?.();
                active = null;
                schedule();
                return;
              }
              if (operation.type === "put" && nextWriteFailure) {
                // 요청 error가 먼저 버블링되고, abort 때 transaction.error가 채워집니다.
                operation.request.error = nextWriteFailure;
                transaction.onerror?.({ target: operation.request });
                transaction.error = nextWriteFailure;
                nextWriteFailure = null;
                transaction.abort();
                return;
              }
              operation.request.result =
                operation.type === "get"
                  ? structuredClone(working.get(operation.key))
                  : operation.key;
              if (operation.type === "put")
                working.set(operation.key, structuredClone(operation.value));
              operation.request.onsuccess?.();
              queueMicrotask(drain);
            };
            const operation = (type, key, value) => {
              const request = {};
              operations.push({ type, key, value, request });
              return request;
            };
            transaction.objectStore = () => ({
              get: (key) => operation("get", key),
              put: (value, key) => operation("put", key, value),
            });
            transactions.push(transaction);
            queueMicrotask(schedule);
            return transaction;
          },
        };
        connections.add(request.result);
        if (upgrading) request.onupgradeneeded?.();
        request.onsuccess();
      });
      return request;
    },
  };
  return api;
}

function harness({
  indexedDB = fakeIndexedDB(),
  storage = new Map(),
  fetch: fetcher,
  config = {},
  clientSource = source,
} = {}) {
  const fetchCalls = [];
  const window = {
    FISH_CONFIG: config,
    indexedDB,
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
    location: { protocol: "http:" },
    crypto: webcrypto,
    Blob,
    fetch: async (...args) => {
      fetchCalls.push(args);
      return fetcher
        ? fetcher(...args)
        : new Response(
            JSON.stringify({
              data: { title: "논문" },
              meta: {
                model: "test-model",
                usage: { input_tokens: 5, output_tokens: 3 },
              },
            }),
            { headers: { "Content-Type": "application/json" } },
          );
    },
  };
  vm.runInNewContext(clientSource, {
    window,
    URL,
    structuredClone,
    Date,
    Error,
    Promise,
    Object,
  });
  return { runtime: window.FishRuntime, fetchCalls, storage, indexedDB };
}

test("migrates legacy results once, preserves original, and survives a new page", async () => {
  const storage = new Map([
    [
      "txd-local-v1",
      JSON.stringify({
        papers: { p1: { title: "Legacy" } },
        data: {},
        rows: {},
      }),
    ],
  ]);
  const indexedDB = fakeIndexedDB();
  const first = harness({ storage, indexedDB });
  await first.runtime.initStorage();
  assert.equal(first.runtime.load().papers.p1.title, "Legacy");
  const next = first.runtime.load();
  next.papers.p1.title = "Saved";
  assert.equal(first.runtime.load().papers.p1.title, "Legacy");
  await first.runtime.save(next);
  assert.equal(
    JSON.parse(storage.get("txd-local-v1")).papers.p1.title,
    "Legacy",
  );
  const reloaded = harness({ storage, indexedDB });
  await reloaded.runtime.initStorage();
  assert.equal(reloaded.runtime.load().papers.p1.title, "Saved");
});

test("bubbled quota error stays storage_full and leaves data intact before abort", async () => {
  const { runtime, indexedDB } = harness();
  await runtime.initStorage();
  const originalRevision = indexedDB.data.get("workspace_revision");
  const next = runtime.load();
  next.papers.p1 = { title: "Pending" };
  indexedDB.failNextWrite(new DOMException("Full", "QuotaExceededError"));
  await assert.rejects(runtime.save(next), { code: "storage_full" });
  assert.equal(runtime.load().papers.p1, undefined);
  assert.equal(indexedDB.data.get("workspace").papers.p1, undefined);
  assert.equal(indexedDB.data.get("workspace_revision"), originalRevision);
  await runtime.save(next);
  assert.equal(runtime.load().papers.p1.title, "Pending");
});

test("stale tab cannot overwrite another tab and keeps its own backup readable", async () => {
  const indexedDB = fakeIndexedDB();
  const first = harness({ indexedDB }).runtime;
  await first.initStorage();
  const second = harness({ indexedDB }).runtime;
  await second.initStorage();
  const oldSnapshot = second.load();
  const saved = first.load();
  saved.papers.p1 = { id: "p1", title: "First tab" };
  saved.data.p1 = { publication: { title: "First tab" } };
  saved.rows.p1 = [{ value: 3 }];
  await first.save(saved);
  const revision = indexedDB.data.get("workspace_revision");
  const stale = second.load();
  stale.papers.p2 = { id: "p2", title: "Second tab" };
  await assert.rejects(
    second.save(stale),
    (error) =>
      error.code === "storage_conflict" && /JSON.*새로고침/.test(error.message),
  );
  assert.deepEqual(second.load(), oldSnapshot);
  assert.deepEqual(indexedDB.data.get("workspace"), saved);
  assert.equal(indexedDB.data.get("workspace_revision"), revision);
  assert.deepEqual(stale.papers.p2, { id: "p2", title: "Second tab" });
  await assert.rejects(second.save(stale), { code: "storage_conflict" });
  const reloaded = harness({ indexedDB }).runtime;
  await reloaded.initStorage();
  const latest = reloaded.load();
  latest.papers.p2 = stale.papers.p2;
  await reloaded.save(latest);
  assert.deepEqual(Object.keys(indexedDB.data.get("workspace").papers), [
    "p1",
    "p2",
  ]);
  assert.equal(Object.hasOwn(reloaded.load(), "workspace_revision"), false);
});

test("simultaneous tab writes compare revisions inside their atomic transaction", async () => {
  const indexedDB = fakeIndexedDB();
  const first = harness({ indexedDB }).runtime;
  const second = harness({ indexedDB }).runtime;
  await first.initStorage();
  await second.initStorage();
  const a = first.load();
  const b = second.load();
  a.papers.a = { id: "a" };
  b.papers.b = { id: "b" };
  const outcomes = await Promise.allSettled([first.save(a), second.save(b)]);
  assert.equal(
    outcomes.filter((result) => result.status === "fulfilled").length,
    1,
  );
  assert.equal(
    outcomes.find((result) => result.status === "rejected").reason.code,
    "storage_conflict",
  );
  assert.equal(Object.keys(indexedDB.data.get("workspace").papers).length, 1);
  assert.equal(indexedDB.data.get("workspace_revision"), 2);
});

test("same-tab queued snapshots use the revision after their own preceding save", async () => {
  const { runtime, indexedDB } = harness();
  await runtime.initStorage();
  const first = runtime.load();
  first.papers.a = { id: "a", title: "First" };
  const second = structuredClone(first);
  second.papers.b = { id: "b", title: "Second" };
  await Promise.all([runtime.save(first), runtime.save(second)]);
  assert.deepEqual(runtime.load(), second);
  assert.deepEqual(indexedDB.data.get("workspace"), second);
  assert.equal(indexedDB.data.get("workspace_revision"), 3);
});

test("simultaneous first initialization migrates once without overwriting the winner", async () => {
  const indexedDB = fakeIndexedDB();
  const legacy = (title) =>
    new Map([["txd-local-v1", JSON.stringify({ papers: { p: { title } } })]]);
  const first = harness({ indexedDB, storage: legacy("First legacy") }).runtime;
  const second = harness({
    indexedDB,
    storage: legacy("Second legacy"),
  }).runtime;
  await Promise.all([first.initStorage(), second.initStorage()]);
  assert.equal(indexedDB.data.get("workspace_revision"), 1);
  assert.deepEqual(first.load(), second.load());
  assert.deepEqual(first.load(), indexedDB.data.get("workspace"));
});

test("existing database without revision metadata is preserved and upgraded on save", async () => {
  const indexedDB = fakeIndexedDB({ version: 1 });
  const original = { papers: { p: { title: "Existing" } }, data: {}, rows: {} };
  indexedDB.data.set("workspace", structuredClone(original));
  const runtime = harness({ indexedDB }).runtime;
  await runtime.initStorage();
  assert.equal(indexedDB.version, 2);
  assert.deepEqual(indexedDB.data.get("workspace"), original);
  assert.equal(indexedDB.data.has("workspace_revision"), false);
  const next = runtime.load();
  next.papers.p.title = "Updated";
  await runtime.save(next);
  assert.equal(indexedDB.data.get("workspace_revision"), 1);
  assert.equal(indexedDB.data.get("workspace").papers.p.title, "Updated");
});

test("database upgrade closes an older client tab and blocks its version-1 reopen", async () => {
  const indexedDB = fakeIndexedDB();
  const oldClient = harness({
    indexedDB,
    clientSource: source.replace(
      "const DATABASE_VERSION = 2",
      "const DATABASE_VERSION = 1",
    ),
  }).runtime;
  await oldClient.initStorage();
  const original = oldClient.load();
  original.papers.p1 = { id: "p1", title: "Preserved before upgrade" };
  await oldClient.save(original);
  const current = harness({ indexedDB }).runtime;
  await current.initStorage();
  assert.equal(indexedDB.version, 2);
  assert.deepEqual(current.load(), original);
  const oldChange = oldClient.load();
  oldChange.papers.old = { id: "old" };
  await assert.rejects(oldClient.save(oldChange), {
    code: "storage_unavailable",
  });
  assert.deepEqual(indexedDB.data.get("workspace"), original);
  assert.deepEqual(oldClient.load(), original);
});

test("does not replace malformed legacy data with an empty workspace", async () => {
  const { runtime, indexedDB } = harness({
    storage: new Map([["txd-local-v1", "{bad"]]),
  });
  await assert.rejects(runtime.initStorage(), { code: "invalid_storage" });
  assert.equal(indexedDB.data.has("workspace"), false);
});

test("public extraction uses configured backend without a token or saved URL", async () => {
  const storage = new Map([["fish-api-base-url", "http://localhost:9999"]]);
  const { runtime, fetchCalls } = harness({
    storage,
    config: { apiBaseUrl: "https://backend.example/" },
  });
  const sample = runtime.createSample();
  const data = await sample.json("Extract JSON");
  assert.equal(data.title, "논문");
  assert.equal(fetchCalls[0][0], "https://backend.example/api/sample");
  assert.equal(fetchCalls[0][1].headers.Authorization, undefined);
  assert.equal(fetchCalls[0][1].credentials, "omit");
  assert.deepEqual(JSON.parse(fetchCalls[0][1].body), {
    prompt: "Extract JSON",
    images: [],
  });
  assert.equal(storage.get("fish-api-base-url"), "http://localhost:9999");
  assert.equal(sample.calls.length, 1);
  assert.equal(sample.calls[0].usage.input_tokens, 5);
  assert.equal(sample.calls[0].model, "test-model");
});

test("a token-protected service stays unavailable without exposing token configuration", async () => {
  const { runtime, fetchCalls } = harness({
    fetch: async () =>
      new Response(
        JSON.stringify({ configured: true, accessMode: "token", maxImages: 4 }),
      ),
  });
  await runtime.checkHealth();
  await assert.rejects(runtime.createSample().json("Extract JSON"), {
    code: "service_unavailable",
  });
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0][1].headers.Authorization, undefined);
});

test("bad deployed configuration does not silently fall back to the page origin", async () => {
  const { runtime, fetchCalls } = harness({
    config: { apiBaseUrl: "http://remote.example" },
  });
  await assert.rejects(runtime.checkHealth(), { code: "invalid_config" });
  assert.equal(fetchCalls.length, 0);
});

test("rejects insecure remote or credential-bearing backend URLs", () => {
  const { runtime } = harness();
  for (const baseUrl of [
    "http://example.com",
    "https://name:pass@example.com",
    "https://example.com?key=x",
    "javascript:alert(1)",
  ]) {
    assert.throws(() => runtime.configure({ baseUrl }), {
      code: "invalid_config",
    });
  }
  runtime.configure({ baseUrl: "http://localhost:3000" });
  assert.equal(runtime.getConfiguration().baseUrl, "http://localhost:3000");
});

test("records refused responses without a success record or paid retries", async () => {
  const { runtime, fetchCalls } = harness({
    fetch: async () =>
      new Response(
        JSON.stringify({
          error: { code: "refused", message: "refused" },
          meta: {
            model: "test-model",
            usage: { input_tokens: 9, output_tokens: 1 },
          },
        }),
        { status: 422 },
      ),
  });
  const sample = runtime.createSample();
  await assert.rejects(sample.json("Extract JSON"), { code: "refused" });
  assert.equal(fetchCalls.length, 1);
  assert.equal(sample.calls.length, 1);
  assert.equal(sample.calls[0].error_code, "refused");
  assert.equal(sample.calls[0].usage.input_tokens, 9);
});

test("cancelled work never calls the server", async () => {
  const { runtime, fetchCalls } = harness();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    runtime.createSample().json("Extract JSON", { signal: controller.signal }),
    { code: "cancelled" },
  );
  assert.equal(fetchCalls.length, 0);
});

test("health works without a token and updates the advertised image limit", async () => {
  const { runtime, fetchCalls } = harness({
    fetch: async () =>
      new Response(
        JSON.stringify({
          configured: true,
          accessMode: "public",
          maxImages: 2,
        }),
      ),
  });
  await runtime.checkHealth();
  assert.equal(fetchCalls[0][1].headers.Authorization, undefined);
  assert.equal((await runtime.createSample().limits()).images.maxCount, 2);
});
