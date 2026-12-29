/**
 * 팀의 60개 기준으로 작성한 검토 JSON을 검사하고 CSV로 옮깁니다.
 * 새로운 모델 호출이나 원문 자동 채점은 하지 않습니다. 기록된 근거의 진위와
 * 전체 범위 검토 여부는 검토자가 확인해야 하며, 미채점은 점수로 바꾸지 않습니다.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const CRITERION_COUNT = 60;
const VERDICTS = new Set([null, "O", "X", "N/A"]);
const EVIDENCE_TYPES = new Set(["paper", "candidate", "ui", "external"]);
const HASH = /^[a-f0-9]{64}$/i;

function object(value, at) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`${at}: 객체가 필요합니다.`);
}

function string(value, at, { empty = false } = {}) {
  if (typeof value !== "string" || (!empty && !value.trim()))
    throw new Error(`${at}: ${empty ? "" : "비어 있지 않은 "}문자열이 필요합니다.`);
}

function criterionId(value, at) {
  if (!Number.isInteger(value) || value < 1 || value > CRITERION_COUNT)
    throw new Error(`${at}: 기준 번호는 1~60 정수여야 합니다.`);
}

function sha256(value, at) {
  if (typeof value !== "string" || !HASH.test(value))
    throw new Error(`${at}: SHA-256 64자리 16진수 문자열이 필요합니다.`);
  return value.toLowerCase();
}

export function validateRubric(rubric) {
  object(rubric, "rubric");
  if (!Array.isArray(rubric.criteria) || rubric.criteria.length !== CRITERION_COUNT)
    throw new Error("rubric.criteria: 1~60 기준이 각각 한 번씩 필요합니다.");
  const ids = new Set();
  for (const [index, criterion] of rubric.criteria.entries()) {
    const at = `rubric.criteria[${index}]`;
    object(criterion, at);
    criterionId(criterion.id, `${at}.id`);
    if (ids.has(criterion.id)) throw new Error(`${at}.id: 중복 기준입니다.`);
    ids.add(criterion.id);
    for (const key of ["domain", "label", "pass_rule", "excel_column", "source_cell"])
      string(criterion[key], `${at}.${key}`);
  }
  if (!Array.isArray(rubric.deferred_criteria))
    throw new Error("rubric.deferred_criteria: 보류 기준 배열이 필요합니다.");
  const deferred = new Set();
  for (const id of rubric.deferred_criteria) {
    criterionId(id, "rubric.deferred_criteria");
    if (deferred.has(id)) throw new Error("rubric.deferred_criteria: 중복 기준입니다.");
    deferred.add(id);
  }
  if (!Array.isArray(rubric.grades) || !rubric.grades.length)
    throw new Error("rubric.grades: 등급 기준이 필요합니다.");
  const thresholds = new Set();
  const labels = new Set();
  for (const [index, grade] of rubric.grades.entries()) {
    const at = `rubric.grades[${index}]`;
    object(grade, at);
    string(grade.label, `${at}.label`);
    string(grade.description, `${at}.description`);
    if (typeof grade.minimum !== "number" || !Number.isFinite(grade.minimum) ||
        grade.minimum < 0 || grade.minimum > 1)
      throw new Error(`${at}.minimum: 0~1 비율의 수치가 필요합니다.`);
    if (thresholds.has(grade.minimum) || labels.has(grade.label))
      throw new Error(`${at}: 등급 이름·하한은 중복할 수 없습니다.`);
    thresholds.add(grade.minimum);
    labels.add(grade.label);
  }
  if (!thresholds.has(0))
    throw new Error("rubric.grades: 0점까지 포함하는 minimum: 0 등급이 필요합니다.");
  return rubric;
}

export function validateReview(rubric, review, { rubricSha256 } = {}) {
  validateRubric(rubric);
  object(review, "review");
  if (review.schema_version !== 1)
    throw new Error("review.schema_version: 1이 필요합니다.");
  string(review.paper_id, "review.paper_id");
  const actualHash = sha256(rubricSha256, "rubricSha256");
  if (sha256(review.rubric_sha256, "review.rubric_sha256") !== actualHash)
    throw new Error("review.rubric_sha256: 실제 기준 파일의 SHA-256과 다릅니다.");
  sha256(review.candidate_sha256, "review.candidate_sha256");
  if (!Array.isArray(review.items) || review.items.length !== CRITERION_COUNT)
    throw new Error("review.items: 1~60 기준이 각각 한 번씩 필요합니다.");
  const seen = new Set();
  const deferred = new Set(rubric.deferred_criteria);
  let reviewed = false;
  for (const [index, item] of review.items.entries()) {
    const at = `review.items[${index}]`;
    object(item, at);
    criterionId(item.criterion_id, `${at}.criterion_id`);
    if (seen.has(item.criterion_id)) throw new Error(`${at}: 중복 기준입니다.`);
    seen.add(item.criterion_id);
    if (!VERDICTS.has(item.verdict))
      throw new Error(`${at}.verdict: null, O, X, N/A 중 하나여야 합니다.`);
    if (typeof item.coverage_complete !== "boolean")
      throw new Error(`${at}.coverage_complete: boolean 값이 필요합니다.`);
    if (!Array.isArray(item.evidence))
      throw new Error(`${at}.evidence: 근거 배열이 필요합니다.`);
    string(item.note, `${at}.note`, { empty: item.verdict === null });
    for (const [evidenceIndex, evidence] of item.evidence.entries()) {
      const where = `${at}.evidence[${evidenceIndex}]`;
      object(evidence, where);
      if (!EVIDENCE_TYPES.has(evidence.type))
        throw new Error(`${where}.type: paper, candidate, ui, external 중 하나여야 합니다.`);
      for (const key of ["file", "locator", "observation"])
        string(evidence[key], `${where}.${key}`);
    }
    if (deferred.has(item.criterion_id) && item.verdict !== null)
      throw new Error(`${at}: 기준 ${item.criterion_id}은 보류 항목입니다. 확정된 새 기준 파일 없이는 null이어야 합니다.`);
    if (item.verdict === null) continue;
    reviewed = true;
    if (!item.evidence.length)
      throw new Error(`${at}: 판단에는 파일·위치·관찰 내용을 갖춘 근거가 필요합니다.`);
    if ((item.verdict === "O" || item.verdict === "N/A") && !item.coverage_complete)
      throw new Error(`${at}: ${item.verdict}는 coverage_complete: true여야 합니다.`);
    if (item.verdict === "N/A" && !item.evidence.some((e) => e.type === "paper" || e.type === "external"))
      throw new Error(`${at}: N/A에는 원자료 부재를 확인한 paper 또는 external 근거가 필요합니다. 추출결과나 UI의 빈칸만으로 제외할 수 없습니다.`);
  }
  object(review.reviewer, "review.reviewer");
  if (!["llm", "human"].includes(review.reviewer.type))
    throw new Error("review.reviewer.type: llm 또는 human이어야 합니다.");
  string(review.reviewer.name, "review.reviewer.name", { empty: !reviewed });
  string(review.reviewer.model, "review.reviewer.model", {
    empty: !reviewed || review.reviewer.type === "human",
  });
  string(review.reviewer.reviewed_at, "review.reviewer.reviewed_at", { empty: !reviewed });
  const time = review.reviewer.reviewed_at;
  if (time && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(time) || !Number.isFinite(Date.parse(time))))
    throw new Error("review.reviewer.reviewed_at: 시간대가 포함된 ISO 8601 시각이 필요합니다.");
  return review;
}

function gradeFor(score, grades) {
  if (score === null) return null;
  return [...grades].sort((a, b) => b.minimum - a.minimum)
    .find((grade) => score >= grade.minimum)?.label ?? null;
}

export function scoreReview(rubric, review, options) {
  validateReview(rubric, review, options);
  const counts = { total: CRITERION_COUNT, pass: 0, fail: 0, not_applicable: 0, pending: 0 };
  const countKey = { O: "pass", X: "fail", "N/A": "not_applicable" };
  for (const item of review.items)
    counts[item.verdict === null ? "pending" : countKey[item.verdict]] += 1;
  const denominator = counts.pass + counts.fail;
  const complete = counts.pending === 0;
  const subtotal = denominator ? counts.pass / denominator : null;
  // 빈칸은 오답·정답·N/A로 바꾸지 않습니다. 60개가 닫히기 전 공식 점수는 없습니다.
  const score = complete ? subtotal : null;
  return {
    schema_version: 1,
    paper_id: review.paper_id,
    reviewer: structuredClone(review.reviewer),
    review_kind: review.reviewer.type === "llm" ? "llm_assisted_review" : "human_review",
    human_gold: false,
    integrity: {
      rubric_sha256: options.rubricSha256.toLowerCase(),
      rubric_verification: "verified_against_supplied_file_hash",
      candidate_sha256: review.candidate_sha256,
      candidate_verification: "not_verified",
      candidate_verification_note: "후보 원본 전체를 별도로 전달받지 않아 해시 일치를 확인하지 않았습니다. 근거 파일 경로를 자동으로 열지 않습니다.",
      evidence_verification: "provided_not_independently_verified",
    },
    overall: {
      ...counts,
      complete,
      excluded: complete && denominator === 0,
      status: !complete ? "pending" : denominator === 0 ? "excluded" : "complete",
      denominator,
      score,
      score_percent: score === null ? null : score * 100,
      grade: gradeFor(score, rubric.grades),
    },
    reviewed_subtotal: {
      provisional: true,
      note: "검토된 O/X만의 참고 소계입니다. 보류가 남으면 논문 전체 점수·등급으로 사용할 수 없습니다.",
      pass: counts.pass,
      fail: counts.fail,
      not_applicable: counts.not_applicable,
      pending: counts.pending,
      denominator,
      score: subtotal,
      score_percent: subtotal === null ? null : subtotal * 100,
      grade: gradeFor(subtotal, rubric.grades),
    },
    scoring: {
      formula: "O / (O + X)",
      grade_threshold_scale: "ratio_0_to_1",
      deferred_criteria: [...rubric.deferred_criteria],
      grades: structuredClone(rubric.grades),
    },
    coverage: {
      incomplete_reviewed_criteria: review.items
        .filter((item) => item.verdict !== null && !item.coverage_complete)
        .map((item) => item.criterion_id).sort((a, b) => a - b),
      note: "일부 오류를 확인한 X는 전체 범위 검토 전에도 유효합니다. complete는 60개 판정의 입력 완료를 뜻하며 모든 원문·추출값의 전수 검증 완료를 뜻하지 않습니다.",
    },
    limitations: [
      "이 도구는 검토 형식과 산술만 검사합니다. 근거의 진위, 전수 검토, N/A 원자료 부재를 자동 인증하지 않습니다.",
      review.reviewer.type === "llm"
        ? "LLM 판단은 보조 검토입니다. 사람의 정답셋(human gold)이 아닙니다."
        : "사람의 검토 기록도 독립된 정답셋 확정·합의 절차를 자동으로 인증하지 않습니다.",
    ],
    items: structuredClone(review.items).sort((a, b) => a.criterion_id - b.criterion_id),
  };
}

function csvCell(value) {
  let text = value == null ? "" : String(value);
  // 검토 메모·경로가 스프레드시트 수식으로 실행되지 않게 CSV 텍스트만 보호합니다.
  if (/^[\s]*[=+@-]/.test(text) || /^[\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function csv(rows) {
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function reviewCsv(rubric, report) {
  const items = [...report.items].sort((a, b) => a.criterion_id - b.criterion_id);
  const notes = items.filter((item) => item.verdict === "X")
    .map((item) => `${item.criterion_id}: ${item.note}`).join("\n");
  const scoreRow = csv([
    ["paper_id", ...Array.from({ length: CRITERION_COUNT }, (_, i) => i + 1), "오류메모"],
    [report.paper_id, ...items.map((item) => item.verdict), notes],
  ]);
  const criteria = new Map(rubric.criteria.map((criterion) => [criterion.id, criterion]));
  const evidence = [["paper_id", "criterion_id", "domain", "label", "verdict", "coverage_complete", "evidence_type", "file", "locator", "observation", "note"]];
  for (const item of items) {
    const criterion = criteria.get(item.criterion_id);
    // 근거가 없는 미채점 항목도 한 행을 남겨 누락과 공란을 구분합니다.
    for (const entry of item.evidence.length ? item.evidence : [null])
      evidence.push([report.paper_id, item.criterion_id, criterion.domain, criterion.label,
        item.verdict, item.coverage_complete, entry?.type, entry?.file,
        entry?.locator, entry?.observation, item.note]);
  }
  return { scoreRow, evidence: csv(evidence) };
}

export async function writeReviewReport(rubricPath, reviewPath, outputDirectory) {
  // 실제 파일 바이트를 해시합니다. JSON 재직렬화는 공백·순서 차이를 숨길 수 있습니다.
  const [rubricBytes, reviewBytes] = await Promise.all([readFile(rubricPath), readFile(reviewPath)]);
  const rubric = JSON.parse(rubricBytes.toString("utf8").replace(/^\uFEFF/, ""));
  const review = JSON.parse(reviewBytes.toString("utf8").replace(/^\uFEFF/, ""));
  const report = scoreReview(rubric, review, {
    rubricSha256: createHash("sha256").update(rubricBytes).digest("hex"),
  });
  const outputs = reviewCsv(rubric, report);
  // 기존 디렉터리·파일은 덮어쓰지 않습니다. 모든 입력 검사가 끝난 뒤에만 생성합니다.
  await mkdir(outputDirectory, { mode: 0o700 });
  for (const [name, contents] of [
    ["report.json", JSON.stringify(report, null, 2) + "\n"],
    ["score-row.csv", outputs.scoreRow],
    ["evidence.csv", outputs.evidence],
  ]) await writeFile(join(outputDirectory, name), contents, { flag: "wx", mode: 0o600 });
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 5) {
    console.error("사용법: node evaluation/review-results.mjs RUBRIC.json REVIEW.json 새_OUTPUT_DIR");
    process.exitCode = 1;
  } else {
    try {
      const report = await writeReviewReport(...process.argv.slice(2));
      console.log(JSON.stringify({ paper_id: report.paper_id, ...report.overall }, null, 2));
    } catch (error) {
      console.error(`검토 결과를 저장하지 못했습니다: ${error.message}`);
      process.exitCode = 1;
    }
  }
}
