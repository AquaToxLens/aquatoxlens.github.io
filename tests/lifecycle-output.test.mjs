import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const ID = "lifecycle-fixture",
  HASH = "lifecycle-pdf-hash";
const copy = (value) => JSON.parse(JSON.stringify(value));
const empty = () => ({
  papers: {},
  data: {},
  rows: {},
  enrich: {},
  species: {},
  casmap: {},
  kosha: {},
  runs: [],
});
const overview = () => ({
  publication: {
    title: "Lifecycle fixture",
    doi: "10.0000/lifecycle",
    paper_type: "Original research article",
  },
  toxicants: [],
  organisms: [],
  groups: [],
  methods_pages: [1],
  results_sections: [
    { id: "3.1", title: "Results", kind: "endpoint", pages: [1] },
  ],
  review_sections: [],
  figures: [],
  tables: [],
  supplementary: [],
  evidence: [],
});
const oldWorkspace = () => {
  const w = empty();
  w.papers[ID] = {
    id: ID,
    title: "Lifecycle fixture",
    doi: "10.0000/lifecycle",
    nrows: 1,
  };
  w.data[ID] = {
    ...overview(),
    figures: [
      { label: "Fig. 1", page: 1 },
      { label: "Fig. 2", page: 1 },
    ],
    tables: [
      { label: "Table 1", page: 1 },
      { label: "Table 2", page: 1 },
    ],
    figimgs: [1, 2].map((n) => ({
      label: `Fig. ${n}`,
      keep: true,
      url: `https://example.org/original-${n}.png`,
      verification_status: "verified",
      source_note: "original source",
    })),
    tabledata: [1, 2].map((n) => ({
      label: `Table ${n}`,
      columns: ["Dose", "Value"],
      rows: [["1", `${n}`]],
      verification_status: "verified",
    })),
    external_snapshot: {
      species: { "test species": { source: "Previous source" } },
    },
    external_lookups: [{ provider: "Previous source", status: "ok" }],
    meta: {
      status: "complete",
      file_sha256: HASH,
      failed_sections: [],
      failed_tasks: [],
      api_calls: [{ status: "completed", usage: { total_tokens: 10 } }],
    },
  };
  w.rows[ID] = [
    {
      endpoint: "Original endpoint",
      value: 4,
      verification_status: "verified",
    },
  ];
  return w;
};

async function harness({
  initial = empty(),
  outputs = [],
  figures = false,
  external = false,
  externalResult = {},
} = {}) {
  const source = await readFile(new URL("../assets/js/app.js", import.meta.url), "utf8");
  const modules = await Promise.all(
    ["statistics.js", "figures.js", "extraction.js", "source-audit.js"].map(
      (file) => readFile(new URL(`../assets/js/${file}`, import.meta.url), "utf8"),
    ),
  );
  let stored = structuredClone(initial),
    externalResponse = externalResult;
  const requests = [],
    externalRequests = [],
    elements = new Map();
  const element = (id) => {
    if (!elements.has(id))
      elements.set(id, {
        checked: id === "figs" ? figures : id === "external" ? external : false,
        value: "",
        textContent: "",
        innerHTML: "",
        hidden: false,
        disabled: false,
        classList: { add() {}, remove() {} },
        scrollIntoView() {},
      });
    return elements.get(id);
  };
  const context = vm.createContext({
    structuredClone,
    AbortController,
    URL,
    Blob,
    addEventListener() {},
    document: {
      getElementById: element,
      querySelectorAll: () => [],
      createElement: () => ({
        innerHTML: "",
        get value() {
          return this.innerHTML;
        },
      }),
    },
    FishRuntime: {
      load: () => structuredClone(stored),
      save: async (value) => {
        stored = structuredClone(value);
      },
      assets: {},
      enrich: async (input) => {
        externalRequests.push(input);
        if (externalResponse instanceof Error) throw externalResponse;
        return structuredClone(externalResponse);
      },
      createSample: () => {
        const sample = {
          calls: [],
          limits: async () => ({}),
          json: async (prompt) => {
            requests.push(prompt);
            assert.ok(outputs.length, "unexpected model call");
            sample.calls.push({
              status: "completed",
              usage: { total_tokens: 15 },
            });
            return structuredClone(outputs.shift());
          },
        };
        return sample;
      },
    },
  });
  vm.runInContext("globalThis.window=globalThis;", context);
  for (const module of modules) vm.runInContext(module, context);
  const marker = "  /* ---------- 이벤트 ---------- */";
  assert.ok(source.includes(marker));
  // 실제 라이프사이클·저장·상태 함수를 실행하고 브라우저/PDF 렌더링만 대체합니다.
  vm.runInContext(
    source.slice(0, source.indexOf(marker)) +
      `
    readPdf=async()=>({pdf:{},doi:'10.0000/lifecycle',lineNumbers:false,pages:['Source methods. '.repeat(30)],text:'Source methods. '.repeat(30)});
    fileHash=async()=> '${HASH}'; render=()=>{}; renderSheet=()=>{};
    pageImage=async()=>new Blob(['mock image']);
    step=(list,i,cls,text)=>{list[i].cls=cls;if(text)list[i].t=text;};
    globalThis.__app={S,hydrate,extract,redoFigs,figTables,enrichPaper,stageNotices,validatePaperData,validateWorkspaceImport,importJson,tableHtml};
    globalThis.__setFigureTask=fn=>{figTables=fn;};
  }`,
    context,
  );
  const app = context.__app;
  app.hydrate(stored);
  Object.assign(app.S, {
    storageReady: true,
    serviceReady: true,
    file: { name: "fixture.pdf" },
  });
  return {
    app,
    requests,
    externalRequests,
    stored: () => structuredClone(stored),
    setExternal: (value) => {
      externalResponse = value;
    },
    setFigures: (fn) => context.__setFigureTask(fn),
    message: () => element("upmsg").textContent,
  };
}

test("malformed table responses fail the whole table instead of silently dropping rows or columns", async () => {
  const h = await harness();
  for (const output of [
    { rows: [[1, 2]] },
    { columns: ["A", "B"], rows: [[1], [2, 3, 4], { invalid: true }] },
    { columns: ["A"], rows: [[{ nested: "invalid" }]] },
    { columns: ["A"], rows: [] },
  ]) {
    const result = await h.app.figTables(
      { limits: async () => ({}), json: async () => output },
      { pages: ["Source"], text: "Source" },
      [],
      [{ label: "Table 1", page: 1 }],
      [],
      new AbortController().signal,
    );
    assert.match(result.tabledata[0].error, /표 응답/);
    assert.equal(result.tabledata[0].label, "Table 1");
    assert.deepEqual(copy(result.tabledata[0].rows), []);
  }
  const valid = await h.app.figTables(
    {
      limits: async () => ({}),
      json: async () => ({
        columns: ["", "Value"],
        rows: [
          [null, 0],
          ["A", "1.2 ± 0.3"],
        ],
      }),
    },
    { pages: ["Source"], text: "Source" },
    [],
    [{ label: "Table 1", page: 1 }],
    [],
    new AbortController().signal,
  );
  assert.deepEqual(copy(valid.tabledata[0].rows), [
    ["", "0"],
    ["A", "1.2 ± 0.3"],
  ]);
  assert.equal(valid.tabledata[0].error, undefined);
});

test("a malformed table keeps a new extraction partial with the successful Results rows intact", async () => {
  const ov = overview();
  ov.tables = [{ label: "Table 1", page: 1 }];
  const h = await harness({
    figures: true,
    outputs: [
      ov,
      { columns: ["endpoint", "value"], rows: [["Survival", 0]] },
      { columns: ["A", "B"], rows: [[1]] },
    ],
  });
  assert.equal(await h.app.extract(), "partial");
  const w = h.stored(),
    id = Object.keys(w.papers)[0];
  assert.equal(w.rows[id][0].value, 0);
  assert.equal(w.data[id].meta.status, "partial");
  assert.deepEqual(w.data[id].meta.failed_sections, ["figures_tables"]);
  assert.match(w.data[id].tabledata[0].error, /표 응답/);
});

test("failed figure redo retains previous captures and verification while successful siblings update", async () => {
  const initial = oldWorkspace();
  initial.data[ID].meta.failed_sections = ["3.1", "figures_tables"];
  initial.data[ID].meta.failed_tasks = ["3.1"];
  initial.data[ID].meta.status = "partial";
  const h = await harness({ initial });
  h.setFigures(async () => ({
    figimgs: [
      { label: "Fig. 1", keep: false, reason: "처리 실패: temporary failure" },
      { label: "Fig. 2", keep: true, url: "https://example.org/new.png" },
    ],
    tabledata: [
      { label: "Table 1", columns: [], rows: [], error: "temporary failure" },
      { label: "Table 2", columns: ["Value"], rows: [["9"]] },
    ],
  }));
  await h.app.redoFigs(ID);
  const after = h.stored().data[ID];
  assert.deepEqual(after.figimgs[0], initial.data[ID].figimgs[0]);
  assert.deepEqual(after.tabledata[0], initial.data[ID].tabledata[0]);
  assert.equal(after.figimgs[1].url, "https://example.org/new.png");
  assert.deepEqual(after.tabledata[1].rows, [["9"]]);
  assert.deepEqual(h.stored().rows, initial.rows);
  assert.deepEqual(after.meta.api_calls, initial.data[ID].meta.api_calls);
  assert.equal(after.meta.status, "partial");
  assert.equal(after.meta.figure_retry_failures.length, 2);
  assert.ok(
    after.meta.figure_retry_failures.every((item) => item.retained_previous),
  );
  assert.match(h.app.stageNotices(after), /이전 성공본 2개 보존/);
  // 이후 성공해도 다른 본문 구간 실패까지 완료로 바꾸지 않습니다.
  h.setFigures(async () => ({
    figimgs: initial.data[ID].figimgs,
    tabledata: initial.data[ID].tabledata,
  }));
  await h.app.redoFigs(ID);
  assert.deepEqual(h.stored().data[ID].meta.figure_retry_failures, []);
  assert.deepEqual(h.stored().data[ID].meta.failed_sections, ["3.1"]);
  assert.equal(h.stored().data[ID].meta.status, "partial");
});

test("external failure persists separately and a duplicate PDF never repeats paid extraction", async () => {
  const h = await harness({
    external: true,
    outputs: [overview(), { columns: ["endpoint"], rows: [["Survival"]] }],
    externalResult: new Error("Mock network failure"),
  });
  assert.equal(await h.app.extract(), "partial");
  const w = h.stored(),
    id = Object.keys(w.papers)[0],
    originalRows = copy(w.rows[id]);
  assert.equal(w.data[id].meta.status, "complete");
  assert.equal(w.data[id].meta.external_db.status, "failed");
  assert.equal(h.requests.length, 2);
  // 새로 고른 동일 PDF는 본문을 건너뛰되 미완료 외부 단계는 명시합니다.
  h.app.S.batch = true;
  assert.equal(await h.app.extract(), "partial");
  h.app.S.batch = false;
  assert.equal(h.requests.length, 2);
  assert.match(h.message(), /외부 DB 다시 조회/);
  assert.match(h.app.stageNotices(w.data[id]), /외부 DB 조회 실패/);
  h.setExternal({
    lookups: [{ provider: "Mock public DB", status: "ok" }],
    enrich: {},
    species: {},
    casmap: {},
    kosha: {},
  });
  await h.app.enrichPaper(id);
  assert.equal(h.stored().data[id].meta.external_db.status, "complete");
  assert.deepEqual(h.stored().rows[id], originalRows);
  assert.equal(h.requests.length, 2);
  assert.equal(h.externalRequests.length, 2);
  h.app.S.batch = true;
  assert.equal(await h.app.extract(), "skipped");
  assert.equal(h.requests.length, 2);
});

test("cancelled external refresh preserves old lookup provenance and offers lookup-only retry", async () => {
  const initial = oldWorkspace();
  const error = Object.assign(new Error("Mock cancellation"), {
    code: "cancelled",
  });
  const h = await harness({ initial, externalResult: error });
  await assert.rejects(h.app.enrichPaper(ID), /Mock cancellation/);
  const data = h.stored().data[ID];
  assert.equal(data.meta.external_db.status, "cancelled");
  assert.equal(data.meta.external_db.previous_result_retained, true);
  assert.deepEqual(data.external_snapshot, initial.data[ID].external_snapshot);
  assert.deepEqual(data.external_lookups, initial.data[ID].external_lookups);
  assert.deepEqual(h.stored().rows, initial.rows);
  assert.match(h.app.stageNotices(data), /이전 외부 조회 결과는 보존/);
  assert.equal(h.requests.length, 0);
});

test("invalid nested imported tables are rejected atomically and legacy stored damage renders an error", async () => {
  const h = await harness(),
    w = oldWorkspace();
  w.data[ID].tabledata = [{ label: "Table 1", columns: ["A"], rows: null }];
  assert.throws(() => h.app.validateWorkspaceImport(w), /표 Table 1/);
  await assert.rejects(
    h.app.importJson({ text: async () => JSON.stringify({ workspace: w }) }),
    /표 Table 1/,
  );
  assert.deepEqual(h.stored(), empty());
  assert.match(
    h.app.tableHtml(w.data[ID].tabledata[0]),
    /저장된 표 형식이 올바르지 않아/,
  );
  assert.equal(w.data[ID].tabledata[0].rows, null);
  for (const rows of [[[1, 2]], [{ invalid: true }], [[{ nested: true }]]]) {
    w.data[ID].tabledata[0].rows = rows;
    assert.throws(() => h.app.validateWorkspaceImport(w), /표 응답/);
  }
  w.data[ID].tabledata = [
    {
      label: "Table 1",
      columns: [],
      rows: [],
      error: "Previous extraction failed",
    },
  ];
  assert.doesNotThrow(() => h.app.validateWorkspaceImport(w));
  assert.match(
    h.app.tableHtml(w.data[ID].tabledata[0]),
    /Previous extraction failed/,
  );
});

test("the saved eight-paper private workspace remains compatible with nested table validation", async (t) => {
  let fixture;
  try {
    fixture = JSON.parse(
      await readFile(
        new URL(
          "../local-data/feedback-20261225/final-live-all.json",
          import.meta.url,
        ),
        "utf8",
      ),
    );
  } catch (error) {
    if (error.code === "ENOENT")
      return t.skip("Private baseline is not committed");
    throw error;
  }
  const h = await harness(),
    before = JSON.stringify(fixture.workspace);
  assert.doesNotThrow(() => h.app.validateWorkspaceImport(fixture.workspace));
  assert.equal(JSON.stringify(fixture.workspace), before);
});
