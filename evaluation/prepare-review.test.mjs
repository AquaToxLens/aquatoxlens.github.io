import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { prepareReview, sha256 } from "./prepare-review.mjs";

async function fixture(t) {
  const folder = await mkdtemp(path.join(tmpdir(), "aquatox-review-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await mkdir(path.join(folder, "pdfs"));
  const pdf = Buffer.from("%PDF-1.4\nSynthetic test fixture, not a research paper.\n");
  await writeFile(path.join(folder, "pdfs", "test.pdf"), pdf);
  const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aV1EAAAAASUVORK5CYII=";
  const paper = {
    id: "test-paper", publication: { title: "Synthetic fixture", doi: "10.0000/synthetic" },
    meta: { file_name: "test.pdf", file_sha256: sha256(pdf), provider: "synthetic-provider",
      status: "complete", api_calls: [{ response_id: "fixture-response", usage: { total_tokens: 1 } }] },
    results: [{ mean: 0, sd: "", source_text: "zero", requires_manual_review: true }],
    figimgs: [{ label: "Figure 1", url: image }, { label: "Figure 2", url: image }],
    external_snapshot: { species: { test: { status: "notfound" } } },
    external_lookups: [{ provider: "fixture", status: "notfound" }],
  };
  const source = { papers: [paper], workspace: { raw: "restore-only" } };
  const rubric = { schema_version: 1, deferred_criteria: [7,8,20,26],
    criteria: Array.from({ length: 60 }, (_, i) => ({ id: i + 1, domain: "Example",
      label: `Item ${i + 1}`, pass_rule: "Synthetic agreement", source_cell: `D${i + 5}` })) };
  const exportPath = path.join(folder, "export.json"), rubricPath = path.join(folder, "rubric.json");
  await writeFile(exportPath, JSON.stringify(source));
  await writeFile(rubricPath, JSON.stringify(rubric));
  return { folder, source, rubric, pdf, exportPath, rubricPath, pdfDir: path.join(folder, "pdfs"), out: path.join(folder, "output") };
}

test("review package preserves evidence and separates duplicate images without judging or mutating input", async (t) => {
  const f = await fixture(t), before = await readFile(f.exportPath);
  const manifest = await prepareReview(f.exportPath, f.rubricPath, f.pdfDir, f.out);
  const paperDir = path.join(f.out, "test-paper");
  const candidateBytes = await readFile(path.join(paperDir, "candidate.json"));
  const candidate = JSON.parse(candidateBytes);
  const template = JSON.parse(await readFile(path.join(paperDir, "review.template.json")));
  const evidence = JSON.parse(await readFile(path.join(paperDir, "external-evidence.json")));
  const provenance = JSON.parse(await readFile(path.join(paperDir, "manifest.json")));
  assert.deepEqual(await readFile(f.exportPath), before);
  assert.deepEqual(await readFile(path.join(paperDir, "source.pdf")), f.pdf);
  assert.deepEqual(candidate.results, f.source.papers[0].results);
  assert.equal(candidate.meta.api_calls, undefined);
  assert.equal(candidate.meta.provider, undefined);
  assert.deepEqual(provenance.extraction_metadata, f.source.papers[0].meta);
  assert.deepEqual(evidence.external_snapshot, f.source.papers[0].external_snapshot);
  assert.equal(candidate.figimgs[0].url, candidate.figimgs[1].url);
  assert.equal((await readdir(path.join(paperDir, "images"))).length, 1);
  assert.equal(provenance.image_references.length, 2);
  assert.equal(template.candidate_sha256, sha256(candidateBytes));
  assert.equal(template.rubric_sha256, sha256(await readFile(f.rubricPath)));
  assert.equal(template.items.length, 60);
  assert.ok(template.items.every((item) => item.verdict === null && !item.coverage_complete));
  assert.match(template.items[7].note, /보류/);
  assert.equal(manifest.scoring_performed, false);
  assert.equal(manifest.external_requests_made, false);
  const rubricReference = path.resolve(f.out, manifest.shared_files.rubric.file);
  assert.equal(rubricReference, f.rubricPath);
  assert.equal(sha256(await readFile(rubricReference)), manifest.rubric_sha256);
  assert.equal(path.resolve(paperDir, provenance.rubric_file), f.rubricPath);
  const instructionsReference = path.resolve(f.out, manifest.shared_files.instructions.file);
  assert.equal(sha256(await readFile(instructionsReference)), manifest.shared_files.instructions.sha256);
  assert.equal((await readdir(f.out)).includes("common"), false);
  assert.equal(provenance.scoring_performed, false);
  assert.equal(provenance.independent_evaluation_eligible, null);
  assert.equal(JSON.parse(await readFile(path.join(paperDir, "ui-evidence.template.json"))).complete, false);
});

test("JSON-only rubric remains usable after deleting its original workbook", async (t) => {
  const f = await fixture(t);
  f.rubric.source = { file: "removed-original.xlsx", sha256: "b".repeat(64),
    conversion: "Original wording verified before workbook removal" };
  await writeFile(f.rubricPath, JSON.stringify(f.rubric));
  const before = await readFile(f.rubricPath);
  const manifest = await prepareReview(f.exportPath, f.rubricPath, f.pdfDir, f.out);
  assert.deepEqual(await readFile(f.rubricPath), before);
  assert.equal(manifest.rubric_sha256, sha256(before));
  assert.deepEqual((await readdir(f.out)).sort(), ["README.md", "manifest.json", "test-paper"]);
  await assert.rejects(readFile(path.join(f.folder, f.rubric.source.file)), /ENOENT/);
});

test("wrong PDF hash and malformed rubric fail before producing a misleading review package", async (t) => {
  const f = await fixture(t);
  f.source.papers[0].meta.file_sha256 = "a".repeat(64);
  await writeFile(f.exportPath, JSON.stringify(f.source));
  await assert.rejects(prepareReview(f.exportPath, f.rubricPath, f.pdfDir, f.out), /SHA-256/);
  await assert.rejects(readFile(path.join(f.out, "manifest.json")), /ENOENT/);
  f.rubric.criteria[1].id = 1;
  await writeFile(f.rubricPath, JSON.stringify(f.rubric));
  await assert.rejects(prepareReview(f.exportPath, f.rubricPath, f.pdfDir, f.out), /1~60/);
});

test("existing outputs and sanitized ID collisions never overwrite earlier work", async (t) => {
  const f = await fixture(t);
  await mkdir(f.out);
  await writeFile(path.join(f.out, "keep.txt"), "keep");
  await assert.rejects(prepareReview(f.exportPath, f.rubricPath, f.pdfDir, f.out), /이미/);
  assert.equal(await readFile(path.join(f.out, "keep.txt"), "utf8"), "keep");
  f.source.papers.push({ ...f.source.papers[0], id: "test/paper" });
  f.source.papers[0].id = "test:paper";
  await writeFile(f.exportPath, JSON.stringify(f.source));
  await assert.rejects(prepareReview(f.exportPath, f.rubricPath, f.pdfDir, path.join(f.folder, "other")), /중복/);
});

test("development DOI remains excluded even when a package is prepared for a new review", async (t) => {
  const f = await fixture(t);
  f.source.papers[0].publication.doi = "10.3390/ijms25115740";
  await writeFile(f.exportPath, JSON.stringify(f.source));
  await prepareReview(f.exportPath, f.rubricPath, f.pdfDir, f.out);
  const m = JSON.parse(await readFile(path.join(f.out, "test-paper", "manifest.json")));
  assert.equal(m.development_exposure_detected, true);
  assert.equal(m.independent_evaluation_eligible, false);
});
