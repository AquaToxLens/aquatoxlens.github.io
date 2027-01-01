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
  images = false,
  graph = false,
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
    uploads = [],
    externalRequests = [],
    elements = new Map();
  const element = (id) => {
    if (!elements.has(id))
      elements.set(id, {
        checked:
          id === "figs"
            ? figures
            : id === "graph"
              ? graph
              : id === "external"
                ? external
                : false,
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
      assets: {
        upload: async (blob) => {
          uploads.push(blob);
          return {
            id: `image-${uploads.length}`,
            url: `https://example.org/new-${uploads.length}.png`,
          };
        },
      },
      enrich: async (input) => {
        externalRequests.push(input);
        if (externalResponse instanceof Error) throw externalResponse;
        return structuredClone(externalResponse);
      },
      createSample: () => {
        const sample = {
          calls: [],
          limits: async () => (images ? { images: { maxCount: 4 } } : {}),
          json: async (prompt) => {
            requests.push(prompt);
            assert.ok(outputs.length, "unexpected model call");
            const next = outputs.shift();
            if (next?.__error) {
              const { code, reason } = next.__error;
              const usage = {
                input_tokens: 500,
                output_tokens: 16000,
                total_tokens: 16500,
              };
              sample.calls.push({
                response_id: `fixture-${requests.length}`,
                status: "failed",
                error_code: code,
                incomplete_reason: reason,
                usage,
              });
              throw Object.assign(new Error("Mock output-limit failure"), {
                code,
                meta: { incomplete_reason: reason, usage },
              });
            }
            sample.calls.push({
              response_id: `fixture-${requests.length}`,
              status: "completed",
              usage: { total_tokens: 15 },
            });
            return structuredClone(next);
          },
        };
        return sample;
      },
    },
  });
  vm.runInContext("globalThis.window=globalThis;", context);
  for (const module of modules) vm.runInContext(module, context);
  if (images) {
    // 선별 응답과 저장 상태를 검증하고 PDF 영역 검출 자체는 별도 테스트에 맡깁니다.
    context.FishFigures = {
      ...context.FishFigures,
      analyzePage: async () => ({}),
      resolveRegion: () => ({
        box: [0, 0, 1, 1],
        crop_status: "pdf_image_region",
        region_method: "synthetic fixture",
        reason: "fixture boundary",
      }),
    };
    context.pdfjsLib = {};
  }
  const marker = "  /* ---------- 이벤트 ---------- */";
  assert.ok(source.includes(marker));
  // 실제 라이프사이클·저장·상태 함수를 실행하고 브라우저/PDF 렌더링만 대체합니다.
  vm.runInContext(
    source.slice(0, source.indexOf(marker)) +
      `
    readPdf=async()=>({pdf:{},doi:'10.0000/lifecycle',lineNumbers:false,pages:['Source methods. '.repeat(30)],text:'Source methods. '.repeat(30)});
    fileHash=async()=> '${HASH}'; render=()=>{}; renderSheet=()=>{};
    pageImage=async()=>new Blob(['mock image']);
    ${images ? "renderPage=async()=>({width:1200,height:1600,toBlob(fn){fn(new Blob(['mock figure']));}});cropCanvas=canvas=>canvas;" : ""}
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
    uploads,
    externalRequests,
    stored: () => structuredClone(stored),
    setExternal: (value) => {
      externalResponse = value;
    },
    setFigures: (fn) => context.__setFigureTask(fn),
    message: () => element("upmsg").textContent,
  };
}

test("figure label variants preserve selections and reasoned exclusions without merging supplementary or panel labels", async () => {
  const h = await harness({ images: true, graph: true });
  let calls = 0;
  const result = await h.app.figTables(
    {
      limits: async () => ({ images: { maxCount: 4 } }),
      json: async () => {
        calls++;
        return {
          figures: [
            { label: "Fig. S1", keep: false, reason: "선별 기준 밖의 방법 도식" },
            { label: "Fig. 1", keep: true, reason: "핵심 독성 결과" },
            { label: "Fig. 1A", keep: false, reason: "별도로 나열된 중복 표시" },
          ],
        };
      },
    },
    { pdf: {}, pages: ["Source"] },
    ["Figure 1", "Figure S1", "Figure 1A"].map((label) => ({ label, page: 1 })),
    [],
    [],
    new AbortController().signal,
  );
  assert.equal(calls, 1);
  assert.equal(h.uploads.length, 1);
  assert.equal(result.figimgs[0].label, "Figure 1");
  assert.equal(result.figimgs[0].keep, true);
  assert.equal(result.figimgs[0].id, "image-1");
  assert.equal(result.figimgs[1].keep, false);
  assert.equal(result.figimgs[1].reason, "선별 기준 밖의 방법 도식");
  assert.equal(result.figimgs[2].keep, false);
  assert.equal(result.figimgs[2].reason, "별도로 나열된 중복 표시");
  assert.ok(result.figimgs.every((entry) => !entry.reason.startsWith("처리 실패:")));
});

test("missing or malformed figure decisions fail explicitly while valid siblings still save", async () => {
  const invalidEntries = [
    [],
    [null],
    [{ label: "Fig. S1", keep: false, reason: "다른 그림" }],
    [{ label: "Fig. 1A", keep: false, reason: "다른 패널" }],
    [{ label: "Fig. 1", reason: "저장 여부 없음" }],
    [{ label: "Fig. 1", keep: "false", reason: "문자열은 판정 아님" }],
    [{ label: "Fig. 1", keep: null, reason: "이미지 판독 불가" }],
    [{ label: "Fig. 1", keep: false, reason: "" }],
    [{ label: "Fig. 1", keep: true, reason: "   " }],
    [{ label: "Fig. 1", keep: false, reason: {} }],
    [
      { label: "Fig. 1", keep: true, reason: "첫 판정" },
      { label: "Figure 1", keep: false, reason: "충돌한 두 번째 판정" },
    ],
  ];
  for (const entries of invalidEntries) {
    const h = await harness({ images: true, graph: true });
    let calls = 0;
    const stages = [];
    const result = await h.app.figTables(
      {
        limits: async () => ({ images: { maxCount: 4 } }),
        json: async () => {
          calls++;
          return {
            figures: [
              ...entries,
              { label: "Fig. 2", keep: true, reason: "독립된 정상 결과" },
            ],
          };
        },
      },
      { pdf: {}, pages: ["Source"] },
      ["Figure 1", "Figure 2"].map((label) => ({ label, page: 1 })),
      [],
      stages,
      new AbortController().signal,
    );
    assert.equal(calls, 1, "invalid decisions must not retry paid calls");
    assert.equal(result.figimgs.length, 2);
    assert.match(result.figimgs[0].reason, /^처리 실패:.*그림 선별 응답 오류/);
    assert.equal(result.figimgs[0].id, undefined);
    assert.equal(result.figimgs[0].structure, undefined);
    assert.equal(result.figimgs[1].keep, true);
    assert.equal(result.figimgs[1].id, "image-1");
    assert.equal(h.uploads.length, 1);
    assert.equal(stages[0].cls, "err");
  }
  for (const response of [null, {}, { figures: {} }, { figures: "invalid" }]) {
    const h = await harness({ images: true });
    const result = await h.app.figTables(
      {
        limits: async () => ({ images: { maxCount: 4 } }),
        json: async () => response,
      },
      { pdf: {}, pages: ["Source"] },
      [{ label: "Fig. 1", page: 1 }],
      [],
      [],
      new AbortController().signal,
    );
    assert.match(result.figimgs[0].reason, /figures 목록이 없습니다/);
    assert.equal(h.uploads.length, 0);
  }
});

test("an unexplained figure exclusion makes extraction partial without changing successful result rows", async () => {
  const ov = overview();
  ov.figures = [{ label: "Figure 1", page: 1, caption: "Main result" }];
  const h = await harness({
    figures: true,
    images: true,
    graph: true,
    outputs: [
      ov,
      { columns: ["endpoint", "value"], rows: [["Survival", 0]] },
      { figures: [{ label: "Fig. 1", keep: false, reason: "" }] },
    ],
  });
  assert.equal(await h.app.extract(), "partial");
  const w = h.stored(),
    id = Object.keys(w.papers)[0];
  assert.equal(w.rows[id].length, 1);
  assert.equal(w.rows[id][0].value, 0);
  assert.equal(w.data[id].meta.status, "partial");
  assert.deepEqual(w.data[id].meta.failed_sections, ["figures_tables"]);
  assert.match(w.data[id].figimgs[0].reason, /선택 또는 제외 근거가 없습니다/);
  assert.equal(h.requests.length, 3);
});

test("malformed figure decisions on redo retain previous verified images and result rows", async () => {
  const initial = oldWorkspace();
  initial.data[ID].meta.prompt_version = "original-body-prompt";
  initial.data[ID].meta.context_mode = "full-text";
  initial.data[ID].meta.figure_api_calls = [
    {
      prompt_version: "previous-figure-prompt",
      context_mode: "previous-figure-pages",
      run_started_at: "2026-12-20T00:00:00Z",
      status: "completed",
    },
  ];
  const h = await harness({
    initial,
    images: true,
    outputs: [
      {
        figures: [
          { label: "Figure 1", keep: false, reason: "" },
          { label: "Figure 2", keep: true, reason: "핵심 결과" },
        ],
      },
      { columns: ["Value"], rows: [["1"]] },
      { columns: ["Value"], rows: [["2"]] },
    ],
  });
  await h.app.redoFigs(ID);
  const after = h.stored().data[ID];
  assert.deepEqual(after.figimgs[0], initial.data[ID].figimgs[0]);
  assert.equal(after.figimgs[1].url, "https://example.org/new-1.png");
  assert.deepEqual(h.stored().rows, initial.rows);
  assert.equal(after.meta.status, "partial");
  assert.deepEqual(after.meta.failed_sections, ["figures_tables"]);
  assert.equal(after.meta.figure_retry_failures.length, 1);
  assert.equal(after.meta.figure_retry_failures[0].retained_previous, true);
  assert.equal(after.meta.figure_retry_failures[0].label, "Fig. 1");
  assert.equal(after.meta.prompt_version, "original-body-prompt");
  assert.equal(after.meta.context_mode, "full-text");
  assert.equal(after.meta.figure_prompt_version, "fish-openai-v6.5");
  assert.equal(after.meta.figure_context_mode, "figure-pages");
  assert.equal(after.meta.figure_api_calls.length, 4);
  assert.deepEqual(
    after.meta.figure_api_calls[0],
    initial.data[ID].meta.figure_api_calls[0],
  );
  for (const call of after.meta.figure_api_calls.slice(1)) {
    assert.equal(call.prompt_version, "fish-openai-v6.5");
    assert.equal(call.context_mode, "figure-pages");
    assert.ok(Number.isFinite(Date.parse(call.run_started_at)));
  }
  assert.equal(h.requests.length, 3);
});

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

test("output-limited overview recovers all fields and keeps the failed paid call", async () => {
  const full = overview();
  full.publication.title = "Four species and two chemicals";
  full.toxicants = [
    { id: "T1", name: "Chemical A", cas: "1-11-1" },
    { id: "T2", name: "Chemical B", cas: "2-22-2" },
  ];
  full.organisms = ["Species alpha", "Species beta", "Species gamma", "Species delta"].map(
    (scientific_name, index) => ({
      id: `O${index + 1}`,
      scientific_name,
      life_stage: "juvenile",
    }),
  );
  full.groups = full.organisms.map((organism, index) => ({
    id: `G${index + 1}`,
    label: `Design ${index + 1}`,
    organism_id: organism.id,
    toxicant_ids: [index % 2 ? "T2" : "T1"],
    concentrations: ["0 mg/L", "1 mg/L"],
    experiments: [{ id: `E${index + 1}`, source_page: 1 }],
  }));
  full.results_sections[0].group_ids = ["G1", "G2", "G3", "G4"];
  full.results_sections[0].figures = ["Figure 1"];
  full.results_sections[0].tables = ["Table 1"];
  full.figures = [{ label: "Figure 1", page: 1, caption: "Reported graph." }];
  full.tables = [{ label: "Table 1", page: 1, caption: "Reported data." }];
  full.supplementary = [{ label: "Figure S1", mention: "Further results", page: 1 }];
  full.evidence = [
    { entity: "toxicant", id: "T1", field: "name", page: 1, text: "Chemical A" },
    { entity: "group", id: "G4", field: "concentrations", page: 1, text: "1 mg/L" },
  ];
  full.source_issues = [
    { kind: "unit_discrepancy", field: "dose", message: "원문 단위 확인 필요" },
  ];
  const h = await harness({
    outputs: [
      { __error: { code: "incomplete_response", reason: "max_output_tokens" } },
      {
        publication: full.publication,
        toxicants: full.toxicants,
        organisms: full.organisms,
        methods_pages: full.methods_pages,
      },
      { groups: full.groups },
      {
        results_sections: full.results_sections,
        review_sections: full.review_sections,
        figures: full.figures,
        tables: full.tables,
        supplementary: full.supplementary,
      },
      { evidence: full.evidence, source_issues: full.source_issues },
      { columns: ["endpoint", "group_id"], rows: [["Survival", "G4"]] },
    ],
  });
  assert.equal(await h.app.extract(), "complete");
  const saved = h.stored(), id = Object.keys(saved.data)[0];
  const data = saved.data[id];
  for (const key of [
    "publication", "toxicants", "organisms", "groups", "methods_pages",
    "results_sections", "review_sections", "figures", "tables",
    "supplementary", "evidence", "source_issues",
  ])
    assert.deepEqual(
      copy(data[key]),
      key === "publication"
        ? { ...full.publication, paper_type_source: "model" }
        : full[key],
      `Recovered ${key} must be complete`,
    );
  assert.deepEqual(data.groups.map((group) => group.organism_id),
    ["O1", "O2", "O3", "O4"]);
  assert.equal(saved.rows[id][0].group_id, "G4");
  assert.equal(data.meta.api_calls.length, 6);
  assert.equal(data.meta.api_calls[0].status, "failed");
  assert.equal(data.meta.api_calls[0].usage.total_tokens, 16500);
  assert.equal(data.meta.api_calls[0].error_code, "incomplete_response");
  assert.equal(data.meta.recovery_history[0].children.length, 4);
  assert.equal(h.requests.length, 6, "One failed overview, four parts, one result");
  assert.match(h.requests[2], /Known IDs:.*Chemical A/);
  assert.match(h.requests[3], /Known IDs:.*G4/);
  assert.ok(h.requests.slice(1, 5).every((prompt) =>
    prompt.includes("OUTPUT-LIMIT RECOVERY OVERRIDE")));
});

test("overview recovery refuses broken ID links without changing an existing paper", async () => {
  const initial = oldWorkspace();
  const original = copy(initial.data[ID]);
  const full = overview();
  full.toxicants = [{ id: "T1", name: "Chemical A" }];
  full.organisms = [{ id: "O1", scientific_name: "Species alpha" }];
  const h = await harness({
    initial,
    outputs: [
      { __error: { code: "incomplete_response", reason: "max_output_tokens" } },
      {
        publication: full.publication,
        toxicants: full.toxicants,
        organisms: full.organisms,
        methods_pages: [1],
      },
      { groups: [{ id: "G1", organism_id: "O2", toxicant_ids: ["T1"] }] },
    ],
  });
  assert.equal(await h.app.extract(ID), "failed");
  assert.deepEqual(h.stored().data[ID], original);
  assert.equal(h.requests.length, 3);
  assert.equal(h.stored().runs.at(-1).api_calls.length, 3);
  assert.equal(h.stored().runs.at(-1).api_calls[0].status, "failed");
  assert.match(h.message(), /생물 식별자/);
});

test("unrelated overview failures never trigger extra paid recovery calls", async () => {
  for (const error of [
    { code: "incomplete_response", reason: "content_filter" },
    { code: "rate_limited", reason: "max_output_tokens" },
  ]) {
    const h = await harness({ outputs: [{ __error: error }] });
    assert.equal(await h.app.extract(), "failed");
    assert.equal(h.requests.length, 1);
    assert.equal(Object.keys(h.stored().data).length, 0);
    assert.equal(h.stored().runs.at(-1).api_calls.length, 1);
  }
});

test("a recovery fragment that also hits the output limit stops without recursive calls", async () => {
  const h = await harness({
    outputs: [
      { __error: { code: "incomplete_response", reason: "max_output_tokens" } },
      { __error: { code: "incomplete_response", reason: "max_output_tokens" } },
    ],
  });
  assert.equal(await h.app.extract(), "failed");
  assert.equal(h.requests.length, 2);
  assert.equal(Object.keys(h.stored().data).length, 0);
  assert.equal(h.stored().runs.at(-1).api_calls.length, 2);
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
