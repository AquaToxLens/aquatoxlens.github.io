/**
 * 대시보드 내보내기를 논문별 검토 자료로 나눕니다.
 * 유료 API를 호출하거나 자동 채점하지 않고, 입력 파일을 수정하지 않습니다.
 */
import { createHash } from "node:crypto";
import { readFile, writeFile, readdir, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const json = (value) => JSON.stringify(value, null, 2) + "\n";
const safeId = (value) => String(value).replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 130);

async function pdfFiles(directory) {
  const files = [];
  async function visit(folder) {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const target = path.join(folder, entry.name);
      if (entry.isDirectory()) await visit(target);
      else if (entry.isFile() && /\.pdf$/i.test(entry.name)) files.push(target);
    }
  }
  await visit(directory);
  return files;
}

function rubricCriteria(rubric) {
  const items = rubric?.criteria;
  if (!Array.isArray(items) || items.length !== 60 ||
      new Set(items.map((item) => item.id)).size !== 60 ||
      items.some((item) => !Number.isInteger(item.id) || item.id < 1 || item.id > 60 ||
        !item.domain || !item.label || !item.pass_rule))
    throw new Error("기준 정의에는 중복 없는 1~60번 항목과 영역·이름·판정 기준이 필요합니다.");
  if (!Array.isArray(rubric.deferred_criteria) ||
      rubric.deferred_criteria.some((id) => !items.some((item) => item.id === id)))
    throw new Error("deferred_criteria는 기준표에 존재하는 항목 번호 배열이어야 합니다.");
  return [...items].sort((a, b) => a.id - b.id);
}

function imageBytes(value) {
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(value);
  if (!match) throw new Error("지원하지 않거나 손상된 내장 이미지입니다.");
  const bytes = Buffer.from(match[2], "base64");
  const ext = match[1] === "jpeg" ? "jpg" : match[1];
  const valid = ext === "png" ? bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
    : ext === "jpg" ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
      : bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  if (!valid) throw new Error("내장 이미지의 형식과 실제 바이트가 다릅니다.");
  return { bytes, ext };
}

/** 이미지 바이트는 그대로 분리하고 JSON 위치와 파일의 대응을 남깁니다. */
function separateImages(input) {
  const files = new Map(), references = [];
  function walk(value, pointer = "") {
    if (typeof value === "string" && value.startsWith("data:image/")) {
      const { bytes, ext } = imageBytes(value), digest = sha256(bytes);
      if (!files.has(digest)) files.set(digest, {
        path: `images/image-${String(files.size + 1).padStart(2, "0")}.${ext}`,
        sha256: digest, bytes,
      });
      const file = files.get(digest);
      references.push({ json_pointer: pointer, file: file.path, sha256: digest });
      return file.path;
    }
    if (Array.isArray(value)) return value.map((item, i) => walk(item, `${pointer}/${i}`));
    if (value && typeof value === "object") return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, walk(item,
        `${pointer}/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`)]),
    );
    return value;
  }
  return { candidate: walk(input), files: [...files.values()], references };
}

function publicRubricMarkdown(rubric, criteria) {
  const cell = (v) => String(v ?? "").replaceAll("|", "\\|").replaceAll("\n", "<br>");
  return `# 평가 기준\n\n원본 파일: ${rubric.source?.file || "별도 기준표"}\n\n` +
    "| 번호 | 영역 | 항목 | O 판정 기준 | 원본 셀 |\n|---|---|---|---|---|\n" +
    criteria.map((c) => `| ${c.id} | ${cell(c.domain)} | ${cell(c.label)} | ${cell(c.pass_rule)} | ${cell(c.source_cell)} |`).join("\n") +
    `\n\n기준 정의의 전체 규칙과 보류 목록은 rubric.json을 함께 확인하세요.\n`;
}

export async function prepareReview(exportPath, rubricPath, pdfDirectory, outputDirectory) {
  // 출력 폴더는 새로 만들며 기존 결과를 덮어쓰지 않습니다.
  try { await stat(outputDirectory); throw new Error("출력 경로가 이미 있습니다. 새 폴더를 지정하세요."); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  const exportBytes = await readFile(exportPath), rubricBytes = await readFile(rubricPath);
  const source = JSON.parse(exportBytes), rubric = JSON.parse(rubricBytes);
  const criteria = rubricCriteria(rubric), rubricDigest = sha256(rubricBytes);
  if (!Array.isArray(source.papers) || !source.papers.length)
    throw new Error("대시보드 JSON 전체 내보내기의 papers 배열이 필요합니다.");
  const ids = source.papers.map((paper) => safeId(paper?.id || ""));
  if (ids.some((id) => !id) || new Set(ids).size !== ids.length)
    throw new Error("논문 ID가 비어 있거나 출력 폴더 이름이 중복됩니다.");
  const pdfs = await pdfFiles(pdfDirectory), pdfIndex = new Map();
  // 이름이 같아도 원본 PDF의 SHA-256이 일치해야 합니다.
  for (const file of pdfs) {
    const bytes = await readFile(file);
    if (bytes.toString("ascii", 0, 5) !== "%PDF-") continue;
    const digest = sha256(bytes);
    if (!pdfIndex.has(digest)) pdfIndex.set(digest, file);
  }
  const instructions = await readFile(new URL("./review-instructions.md", import.meta.url));
  const exclusions = await readFile(new URL("../docs/research/development-exclusions.md", import.meta.url), "utf8");
  const knownDevelopmentDois = new Set((exclusions.match(/10\.\d{4,9}\/[^\s|)]+/g) || [])
    .map((doi) => doi.replace(/[.,;]+$/, "").toLowerCase()));
  const plans = source.papers.map((paper, i) => {
    const digest = paper.meta?.file_sha256;
    if (!/^[a-f0-9]{64}$/i.test(digest || "") || !pdfIndex.has(digest))
      throw new Error(`${paper.id}: 추출 기록과 SHA-256이 일치하는 원문 PDF가 없습니다.`);
    const input = structuredClone(paper), originalMeta = structuredClone(input.meta || {});
    // 모델 상표·사용량으로 채점이 달라지지 않도록 과학 자료와 실행 이력을 분리합니다.
    for (const key of ["provider", "api_calls", "figure_api_calls", "recovery_history"])
      delete input.meta[key];
    const external = {
      paper_id: paper.id,
      external_snapshot: input.external_snapshot ?? null,
      external_lookups: input.external_lookups ?? [],
      warning: "추출 시스템이 저장한 조회 결과입니다. 독립된 정답이 아니며 공식 원자료와 대조하세요.",
    };
    delete input.external_snapshot;
    delete input.external_lookups;
    input.external_evidence_file = "external-evidence.json";
    const separated = separateImages(input), candidateBytes = Buffer.from(json(separated.candidate));
    const doi = String(paper.publication?.doi || "").replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").toLowerCase();
    return { paper, id: ids[i], pdf: pdfIndex.get(digest), digest, originalMeta,
      external, separated, candidateBytes, candidateDigest: sha256(candidateBytes),
      development: knownDevelopmentDois.has(doi) };
  });
  let originalRubric;
  if (rubric.source?.file) {
    if (path.basename(rubric.source.file) !== rubric.source.file)
      throw new Error("기준표 원본 이름에는 경로를 넣을 수 없습니다.");
    originalRubric = await readFile(path.join(path.dirname(rubricPath), rubric.source.file));
    if (sha256(originalRubric) !== rubric.source.sha256)
      throw new Error("기준표 원본의 SHA-256이 정의 파일과 다릅니다.");
  }
  await mkdir(outputDirectory, { recursive: false });
  const common = path.join(outputDirectory, "common");
  await mkdir(common);
  const save = (name, bytes) => writeFile(name, bytes, { flag: "wx" });
  await save(path.join(common, "rubric.json"), rubricBytes);
  await save(path.join(common, "review-instructions.md"), instructions);
  const verbatim = path.join(path.dirname(rubricPath), "평가기준_원문변환.md");
  try { await save(path.join(common, "rubric.md"), await readFile(verbatim)); }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    await save(path.join(common, "rubric.md"), publicRubricMarkdown(rubric, criteria));
  }
  if (originalRubric) await save(path.join(common, rubric.source.file), originalRubric);
  const manifest = { schema_version: 1, created_at: new Date().toISOString(),
    export_sha256: sha256(exportBytes), rubric_sha256: rubricDigest,
    scoring_performed: false, external_requests_made: false,
    note: "논문별 전달 자료입니다. 원문·실제 화면·공식 외부 자료 확인 없이 채점하지 마세요.",
    papers: [] };
  for (const plan of plans) {
    const folder = path.join(outputDirectory, plan.id);
    await mkdir(folder);
    await mkdir(path.join(folder, "images"));
    await save(path.join(folder, "source.pdf"), await readFile(plan.pdf));
    await save(path.join(folder, "candidate.json"), plan.candidateBytes);
    await save(path.join(folder, "external-evidence.json"), json(plan.external));
    for (const file of plan.separated.files)
      await save(path.join(folder, file.path), file.bytes);
    await save(path.join(folder, "review.template.json"), json({
      schema_version: 1, paper_id: plan.paper.id, rubric_sha256: rubricDigest,
      candidate_sha256: plan.candidateDigest,
      reviewer: { type: "llm", name: "", model: "", reviewed_at: "" },
      items: criteria.map((criterion) => ({ criterion_id: criterion.id,
        verdict: null, coverage_complete: false, evidence: [],
        note: rubric.deferred_criteria.includes(criterion.id)
          ? "기준 정의 확인 전 보류. N/A로 치환하지 않음." : "" })),
    }));
    await save(path.join(folder, "ui-evidence.template.json"), json({
      schema_version: 1, paper_id: plan.paper.id, captured_at: null,
      app_version: null, viewport: null, complete: false, captures: [],
      instructions: "실제 화면·확대창·선택 종/물질·링크 방문 기록을 파일/시각과 함께 추가하세요. 빈 양식은 화면 검증 증거가 아닙니다.",
      required_checks: [
        { criteria: [31,32,33,34,35], state: "각 그림의 선택 화면 및 확대 화면", status: "pending" },
        { criteria: [36,37,38,39,40,56], state: "각 종의 실제 로드된 사진과 정보·출처", status: "pending" },
        { criteria: [41,42,43,44,45,57], state: "종·연도·지역·단위가 보이는 생산 통계 및 원자료", status: "pending" },
        { criteria: [46,47,48,49,50,58], state: "각 물질·규제 관할·조건 및 원문 방문 결과", status: "pending" },
        { criteria: [51,52,53,54,55,59,60], state: "선택 물질의 MSDS 요약·버전·원문 방문 결과", status: "pending" },
      ],
    }));
    const paperManifest = {
      schema_version: 1, paper_id: plan.paper.id, doi: plan.paper.publication?.doi || "",
      source_pdf: { file: "source.pdf", original_name: path.basename(plan.pdf), sha256: plan.digest },
      candidate_sha256: plan.candidateDigest, rubric_sha256: rubricDigest,
      extraction_metadata: plan.originalMeta,
      image_files: plan.separated.files.map(({ bytes, ...file }) => ({ ...file, bytes: bytes.length })),
      image_references: plan.separated.references,
      result_rows: Array.isArray(plan.paper.results) ? plan.paper.results.length : 0,
      development_exposure_detected: plan.development,
      independent_evaluation_eligible: plan.development ? false : null,
      exclusion_check_note: "공개 개발 제외 문서의 DOI 대조이며 모든 개발 노출을 보증하지 않습니다. 팀의 최종 분할 확인이 필요합니다.",
      ui_evidence_status: "not_collected_by_preparer",
    };
    await save(path.join(folder, "manifest.json"), json(paperManifest));
    await save(path.join(folder, "README.md"), `# 논문 검토 자료\n\n${plan.paper.publication?.title || plan.paper.id}\n\n` +
      "1. common/review-instructions.md를 Claude 대화에 붙여 넣습니다.\n" +
      "2. common/rubric.md와 rubric.json, 이 폴더의 source.pdf·candidate.json·external-evidence.json·review.template.json을 첨부합니다.\n" +
      "3. images/의 실제 이미지를 첨부하고, 화면 평가에는 실제 캡처·원문 링크 확인 기록을 추가합니다. JSON의 이미지 경로만으로 시각 검사를 대신하지 마세요.\n" +
      "4. 원본 기준 XLSX는 사람이 확인하는 공식 양식입니다. 필요시 함께 첨부합니다.\n" +
      "5. review.template.json의 구조를 유지한 review.json을 받고, 근거와 보류 항목을 사람이 확인합니다.\n\n" +
      `개발 노출 확인: ${plan.development ? "있음 — 최종 독립 평가에 포함하지 않음" : "자동 판정 불가 — 팀 분할 확인 필요"}.\n` +
      "화면 증거 양식은 아직 빈 상태입니다. 누락된 증거를 정상 표시 또는 N/A로 간주하지 마세요.\n");
    manifest.papers.push({ paper_id: plan.paper.id, folder: plan.id,
      candidate_sha256: plan.candidateDigest, source_sha256: plan.digest,
      development_exposure_detected: plan.development,
      result_rows: paperManifest.result_rows, images: plan.separated.files.length });
  }
  await save(path.join(outputDirectory, "manifest.json"), json(manifest));
  await save(path.join(outputDirectory, "README.md"), "# 논문별 교차검토 패키지\n\n" +
    "common/의 기준과 지침은 공통이며 각 논문은 별도 대화에서 검토합니다. 100편 전체 JSON을 한꺼번에 첨부하지 마세요.\n\n" +
    "원문·수치·이용조건은 보존하고 중복 workspace와 base64 이미지는 전달 자료에서 분리했습니다. 서버 요청이나 자동 채점은 실행하지 않았습니다. 원래 대시보드 백업은 그대로 보관하세요.\n\n" +
    "LLM 채점은 검토 초안입니다. 미확인 항목은 공란으로 남기며, 사람의 원문 점검 없이 정답셋으로 취급하지 않습니다.\n");
  return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length !== 4) {
    console.error("사용법: node evaluation/prepare-review.mjs EXPORT.json RUBRIC.json PDF_DIR OUTPUT_DIR");
    process.exitCode = 1;
  } else {
    prepareReview(...args).then((result) => console.log(
      `검토 자료 ${result.papers.length}편 준비 완료. 자동 채점·API 호출 없음.`,
    )).catch((error) => { console.error(error.message); process.exitCode = 1; });
  }
}
