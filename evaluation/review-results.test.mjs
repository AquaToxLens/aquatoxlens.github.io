import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { scoreReview, reviewCsv, writeReviewReport } from "./review-results.mjs";

const RUBRIC_HASH = "a".repeat(64);
const CANDIDATE_HASH = "b".repeat(64);
const options = { rubricSha256: RUBRIC_HASH };

function rubric(deferred = []) {
  return {
    criteria: Array.from({ length: 60 }, (_, i) => ({
      id: i + 1,
      domain: "테스트 영역",
      label: `기준 ${i + 1}`,
      pass_rule: "범위의 모든 항목이 근거와 일치해야 함",
      excel_column: `column-${i + 1}`,
      source_cell: `기준!B${i + 1}`,
    })),
    grades: [
      { label: "미흡", minimum: 0, description: "70% 미만" },
      { label: "보통", minimum: 0.7, description: "70% 이상" },
      { label: "양호", minimum: 0.8, description: "80% 이상" },
      { label: "우수", minimum: 0.9, description: "90% 이상" },
      { label: "최우수", minimum: 0.95, description: "95% 이상" },
    ],
    deferred_criteria: deferred,
  };
}

function evidence(type = "paper") {
  return {
    type,
    file: "private/source.pdf",
    locator: "p. 3, Table 1, A행",
    observation: "요청된 항목의 원문 값을 확인했다.",
  };
}

function review(verdict = null) {
  return {
    schema_version: 1,
    paper_id: "synthetic-paper",
    rubric_sha256: RUBRIC_HASH,
    candidate_sha256: CANDIDATE_HASH,
    reviewer: { type: "llm", name: "검토자", model: "test-model", reviewed_at: "2026-12-29T09:00:00Z" },
    items: Array.from({ length: 60 }, (_, i) => ({
      criterion_id: i + 1,
      verdict,
      coverage_complete: verdict === "O" || verdict === "N/A",
      evidence: verdict === null ? [] : [evidence()],
      note: verdict === null ? "" : "원문 범위와 추출값을 확인한 판단 근거",
    })),
  };
}

function setVerdict(document, id, verdict) {
  Object.assign(document.items[id - 1], {
    verdict,
    coverage_complete: verdict === "O" || verdict === "N/A",
    evidence: verdict === null ? [] : [evidence()],
    note: verdict === null ? "" : `${id}번의 구체적인 판단 근거`,
  });
}

function csvRows(text) {
  const rows = [], row = [];
  let cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const character = text[i];
    if (character === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (character === "," && !quoted) {
      row.push(cell); cell = "";
    } else if (character === "\r" && !quoted && text[i + 1] === "\n") {
      row.push(cell); rows.push([...row]); row.length = 0; cell = ""; i++;
    } else cell += character;
  }
  return rows;
}

test("미채점 템플릿은 공식 점수·등급이 없고 CSV의 60칸도 비어 있다", () => {
  const data = review();
  data.reviewer = { type: "llm", name: "", model: "", reviewed_at: "" };
  const result = scoreReview(rubric([7, 8, 20, 26]), data, options);
  assert.equal(result.overall.pending, 60);
  assert.equal(result.overall.complete, false);
  assert.equal(result.overall.score, null);
  assert.equal(result.overall.grade, null);
  assert.equal(result.reviewed_subtotal.provisional, true);
  assert.equal(result.reviewed_subtotal.score, null);
  const csv = reviewCsv(rubric(), result);
  const rows = csvRows(csv.scoreRow);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].length, 62);
  assert.deepEqual(rows[0], ["paper_id", ...Array.from({ length: 60 }, (_, i) => String(i + 1)), "오류메모"]);
  assert.deepEqual(rows[1].slice(1, 61), Array(60).fill(""));
  assert.equal(csvRows(csv.evidence).length, 61);
});

test("보류 4개는 분모에서 숨겨 전체 점수로 만들지 않고 참고 소계만 표시한다", () => {
  const deferred = [7, 8, 20, 26];
  const data = review("O");
  deferred.forEach((id) => setVerdict(data, id, null));
  setVerdict(data, 2, "X");
  const result = scoreReview(rubric(deferred), data, options);
  assert.equal(result.overall.pending, 4);
  assert.equal(result.overall.denominator, 56);
  assert.equal(result.overall.score, null);
  assert.equal(result.overall.grade, null);
  assert.equal(result.reviewed_subtotal.score, 55 / 56);
  assert.equal(result.reviewed_subtotal.provisional, true);
  assert.equal(result.human_gold, false);
  assert.equal(result.review_kind, "llm_assisted_review");
});

test("완료된 O/(O+X)는 N/A를 분모에서 빼고 원본 0..1 등급 하한을 사용한다", () => {
  const data = review("N/A");
  for (let i = 1; i <= 19; i++) setVerdict(data, i, "O");
  setVerdict(data, 20, "X");
  const result = scoreReview(rubric(), data, options);
  assert.equal(result.overall.complete, true);
  assert.equal(result.overall.pass, 19);
  assert.equal(result.overall.fail, 1);
  assert.equal(result.overall.not_applicable, 40);
  assert.equal(result.overall.denominator, 20);
  assert.equal(result.overall.score, 0.95);
  assert.equal(result.overall.score_percent, 95);
  assert.equal(result.overall.grade, "최우수");
  assert.deepEqual(result.coverage.incomplete_reviewed_criteria, [20]);
  setVerdict(data, 19, "X");
  assert.equal(scoreReview(rubric(), data, options).overall.grade, "우수");
  for (let i = 16; i <= 18; i++) setVerdict(data, i, "X");
  assert.equal(scoreReview(rubric(), data, options).overall.grade, "보통");
});

test("100%와 0%를 계산하되 모두 N/A인 논문은 점수 없이 제외한다", () => {
  const passed = scoreReview(rubric(), review("O"), options).overall;
  assert.equal(passed.score, 1);
  assert.equal(passed.grade, "최우수");
  const failed = scoreReview(rubric(), review("X"), options).overall;
  assert.equal(failed.score, 0);
  assert.equal(failed.grade, "미흡");
  const excluded = scoreReview(rubric(), review("N/A"), options).overall;
  assert.equal(excluded.complete, true);
  assert.equal(excluded.excluded, true);
  assert.equal(excluded.status, "excluded");
  assert.equal(excluded.denominator, 0);
  assert.equal(excluded.score, null);
  assert.equal(excluded.grade, null);
});

test("판정 없는 샘플 확인으로 O를 주거나 후보의 빈칸만 보고 N/A를 줄 수 없다", () => {
  const data = review();
  setVerdict(data, 1, "O");
  data.items[0].coverage_complete = false;
  assert.throws(() => scoreReview(rubric(), data, options), /coverage_complete: true/);
  setVerdict(data, 1, "N/A");
  data.items[0].coverage_complete = false;
  assert.throws(() => scoreReview(rubric(), data, options), /coverage_complete: true/);
  data.items[0].coverage_complete = true;
  data.items[0].evidence = [evidence("candidate"), evidence("ui")];
  assert.throws(() => scoreReview(rubric(), data, options), /paper 또는 external/);
  data.items[0].evidence = [evidence("external")];
  assert.equal(scoreReview(rubric(), data, options).overall.not_applicable, 1);
  data.items[0].note = " ";
  assert.throws(() => scoreReview(rubric(), data, options), /note/);
});

test("60개 기준의 중복·누락·범위 밖 번호와 임의 판정은 거절한다", () => {
  for (const value of ["o", "OK", "", undefined, true, 0]) {
    const data = review();
    data.items[0].verdict = value;
    assert.throws(() => scoreReview(rubric(), data, options), /verdict/);
  }
  for (const id of [0, 61, "1", 1.5]) {
    const data = review();
    data.items[0].criterion_id = id;
    assert.throws(() => scoreReview(rubric(), data, options), /1~60/);
  }
  const duplicate = review();
  duplicate.items[59].criterion_id = 1;
  assert.throws(() => scoreReview(rubric(), duplicate, options), /중복/);
  const missing = review();
  missing.items.pop();
  assert.throws(() => scoreReview(rubric(), missing, options), /각각 한 번/);
});

test("보류 기준·불완전 근거·문자열 boolean은 판단으로 통과하지 않는다", () => {
  const data = review();
  setVerdict(data, 7, "X");
  assert.throws(() => scoreReview(rubric([7, 8, 20, 26]), data, options), /보류 항목/);
  data.items[6].coverage_complete = "false";
  assert.throws(() => scoreReview(rubric(), data, options), /boolean/);
  setVerdict(data, 7, "X");
  data.items[6].evidence = [];
  assert.throws(() => scoreReview(rubric(), data, options), /파일·위치·관찰/);
  data.items[6].evidence = [{ ...evidence(), locator: "" }];
  assert.throws(() => scoreReview(rubric(), data, options), /locator/);
  data.items[6].evidence = [evidence("guess")];
  assert.throws(() => scoreReview(rubric(), data, options), /evidence\[0\].type/);
});

test("기준 해시와 검토자 정보를 검증하고 후보 해시와 근거는 미검증으로 명시한다", () => {
  const data = review("O");
  assert.throws(() => scoreReview(rubric(), data, { rubricSha256: CANDIDATE_HASH }), /SHA-256과 다릅니다/);
  data.candidate_sha256 = "missing";
  assert.throws(() => scoreReview(rubric(), data, options), /candidate_sha256/);
  data.candidate_sha256 = CANDIDATE_HASH;
  data.reviewer.model = "";
  assert.throws(() => scoreReview(rubric(), data, options), /reviewer.model/);
  data.reviewer.type = "human";
  const result = scoreReview(rubric(), data, options);
  assert.equal(result.review_kind, "human_review");
  assert.equal(result.human_gold, false);
  assert.equal(result.integrity.candidate_verification, "not_verified");
  assert.equal(result.integrity.evidence_verification, "provided_not_independently_verified");
  data.reviewer.reviewed_at = "2026-12-29";
  assert.throws(() => scoreReview(rubric(), data, options), /ISO 8601/);
});

test("백분율 정수·중복 등급 등 모호한 기준 파일은 자동 해석하지 않는다", () => {
  const definition = rubric();
  definition.grades[1].minimum = 70;
  assert.throws(() => scoreReview(definition, review(), options), /0~1/);
  definition.grades[1].minimum = 0;
  assert.throws(() => scoreReview(definition, review(), options), /중복/);
  definition.grades = [{ label: "A", minimum: 0.9, description: "90% 이상" }];
  assert.throws(() => scoreReview(definition, review(), options), /minimum: 0/);
});

test("입력 순서·빈칸·근거 문자열은 보존하고 CSV의 수식·따옴표·줄바꿈을 안전하게 기록한다", () => {
  const definition = rubric();
  const data = review();
  setVerdict(data, 4, "X");
  data.paper_id = "=SUM(1,2)";
  data.items[3].note = '표의 "농도", 두 번째 줄\n단위가 다름';
  data.items[3].evidence[0].file = "@external-file";
  data.items.reverse();
  const before = JSON.stringify({ definition, data });
  const result = scoreReview(definition, data, options);
  const output = reviewCsv(definition, result);
  assert.equal(JSON.stringify({ definition, data }), before);
  assert.equal(result.paper_id, "=SUM(1,2)");
  assert.equal(result.items[3].note, '표의 "농도", 두 번째 줄\n단위가 다름');
  const rows = csvRows(output.scoreRow);
  assert.equal(rows[1][0], "'=SUM(1,2)");
  assert.equal(rows[1][4], "X");
  assert.equal(rows[1][1], "");
  assert.equal(rows[1][61], '4: 표의 "농도", 두 번째 줄\n단위가 다름');
  assert.ok(csvRows(output.evidence).some((row) => row[7] === "'@external-file"));
});

test("CLI 출력은 새 폴더만 허용하며 원본 바이트 해시·파일 불변·외부 접근 없음이 유지된다", async (t) => {
  const temporary = await mkdtemp(join(tmpdir(), "aquatox-review-results-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const definition = JSON.stringify(rubric(), null, 2) + "\n";
  const data = review("O");
  data.rubric_sha256 = createHash("sha256").update(definition).digest("hex");
  data.items[0].evidence[0].file = "/does/not/exist/source.pdf";
  const input = JSON.stringify(data, null, 2);
  const rubricPath = join(temporary, "rubric.json");
  const reviewPath = join(temporary, "review.json");
  await writeFile(rubricPath, definition);
  await writeFile(reviewPath, input);
  const output = join(temporary, "report");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error("네트워크 호출 금지"); };
  try {
    const result = await writeReviewReport(rubricPath, reviewPath, output);
    assert.equal(result.overall.score, 1);
    assert.deepEqual((await readdir(output)).sort(), ["evidence.csv", "report.json", "score-row.csv"]);
    const saved = await readFile(join(output, "report.json"), "utf8");
    await assert.rejects(writeReviewReport(rubricPath, reviewPath, output), { code: "EEXIST" });
    assert.equal(await readFile(join(output, "report.json"), "utf8"), saved);
    assert.equal(await readFile(rubricPath, "utf8"), definition);
    assert.equal(await readFile(reviewPath, "utf8"), input);
    // JSON 내용이 같아도 파일 bytes가 달라지면 새 기준 버전을 확인해야 합니다.
    await writeFile(rubricPath, definition + " ");
    await assert.rejects(writeReviewReport(rubricPath, reviewPath, join(temporary, "bad-hash")), /SHA-256과 다릅니다/);
    assert.ok(!(await readdir(temporary)).includes("bad-hash"));
  } finally {
    globalThis.fetch = originalFetch;
  }
  await writeFile(rubricPath, definition);
  const invocation = spawnSync(process.execPath, [fileURLToPath(new URL("./review-results.mjs", import.meta.url)), rubricPath, reviewPath, join(temporary, "cli-report")], { encoding: "utf8" });
  assert.equal(invocation.status, 0, invocation.stderr);
  assert.equal(JSON.parse(invocation.stdout).score, 1);
});
