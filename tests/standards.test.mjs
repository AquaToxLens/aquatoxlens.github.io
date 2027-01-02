import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { photoKind } from "../server/photo-policy.mjs";
const ctx = vm.createContext({});
vm.runInContext(
  readFileSync(new URL("../assets/js/standards.js", import.meta.url), "utf8"),
  ctx,
);
const S = ctx.FishStandards;
const plain = (v) => JSON.parse(JSON.stringify(v));

test("team unit conversions preserve bounds, uncertainty, basis and zero without changing source", () => {
  for (const [raw, kind, value, unit] of [
    ["5 mg/L", "concentration", 5000, "µg/L"],
    ["250 ng/L", "concentration", 0.25, "µg/L"],
    ["1.9 µg/g dw", "feed", 1.9, "mg/kg feed"],
    ["900 nm", "diameter", 0.9, "µm"],
    ["45 mm", "length", 4.5, "cm"],
    ["0.2 kg", "weight", 200, "g"],
    ["5 days", "time", 120, "h"],
    ["30 min", "time", 0.5, "h"],
    ["2 weeks", "time", 336, "h"],
    ["10⁶ microspheres/L", "concentration", 1e6, "particles/L"],
    ["0 µg/L", "concentration", 0, "µg/L"],
  ]) {
    const q = S.quantities(raw, { kind })[0];
    assert.equal(q.values[0], value, raw);
    assert.equal(q.unit, unit, raw);
    assert.equal(q.original, raw);
  }
  assert.equal(
    S.quantities("1.9 µg/g dw", { kind: "feed" })[0].mass_basis,
    "dw",
  );
  assert.equal(
    S.quantities("1.9 µg/g", { kind: "feed" })[0].mass_basis,
    "unknown",
  );
  const q = S.quantities("<0.01 mg/L")[0];
  assert.equal(q.display, "<10 µg/L");
  assert.equal(q.comparison, "<");
  assert.deepEqual(plain(S.quantities("1–2 mg/L")[0].values), [1000, 2000]);
  assert.deepEqual(
    plain(S.quantities("2.2 ± 0.1 mg/L")[0].values),
    [2200, 100],
  );
});
test("does not convert absence, molarity, unknown mass basis or months into plausible numbers", () => {
  for (const raw of ["ND", "NR", "NA"])
    assert(!S.quantities(raw).some((q) => q.values));
  for (const [raw, kind] of [
    ["2 months", "time"],
    ["2 ppm", "concentration"],
    ["2 µg/g", "concentration"],
    ["2 µmol/L", "concentration"],
  ])
    assert.equal(S.quantities(raw, { kind })[0].status, "pending");
  assert.equal(S.unitRule("mg/kg bw/day", "dose").unit, "mg/kg bw/day");
  assert.equal(S.unitRule("mg/kg feed", "dose"), null);
});
test("shared-unit concentration series keeps every reported value and does not misread grouped digits", () => {
  const cip = "CIP: 100, 50, 25, 12.5, 6.25, and 3.13 mg L−1";
  const converted = S.quantities(cip)[0];
  assert.equal(converted.original, cip);
  assert.equal(converted.status, "converted");
  assert.equal(converted.shape, "series");
  assert.equal(converted.matched_text, "100, 50, 25, 12.5, 6.25, and 3.13 mg/L");
  assert.deepEqual(plain(converted.values), [100000, 50000, 25000, 12500, 6250, 3130]);
  assert.equal(converted.unit, "µg/L");
  assert.equal(converted.display, "100000, 50000, 25000, 12500, 6250, 3130 µg/L");

  const smx = S.quantities("SMX: 15, 5, 1.67, 0.56 and 0.19 mg L−1")[0];
  assert.deepEqual(plain(smx.values), [15000, 5000, 1670, 560, 190]);
  assert.equal(smx.shape, "series");
  assert.deepEqual(plain(S.quantities("0, 10, 20 ng/L")[0].values), [0, 0.01, 0.02]);

  const ambiguous = S.quantities("1,000 mg/L")[0];
  assert.equal(ambiguous.status, "pending");
  assert.equal(ambiguous.values, null);
  assert.equal(ambiguous.original, "1,000 mg/L");
  assert.deepEqual(plain(S.quantities("1–2 mg/L")[0].values), [1000, 2000]);
});
test("embryo age, upper-limit exposure time, recovery and observation times remain distinct", () => {
  const group = {
    id: "G1",
    toxicant_ids: ["T1"],
    route: "waterborne and dietary",
    combined_exposure: "yes",
    durations: ["up to 5 days", "10 d", "20 d", "30 d", "from day 7"],
    other_conditions: [{ name: "exposure initiation", value: "144 hpf" }],
    recovery_period: "2 days",
  };
  const original = JSON.stringify(group),
    e = S.exposure(group, { toxicants: [{ id: "T1", name: "one substance" }] });
  assert.equal(JSON.stringify(group), original);
  assert.equal(e.combination, "single_substance");
  assert.equal(e.route_count, 2);
  assert.equal(e.test_type, "미확인");
  assert.equal(e.durations[0].display, "≤120 h");
  assert.deepEqual(
    plain(e.durations.slice(1, 4).map((q) => q.values[0])),
    [240, 480, 720],
  );
  assert.equal(e.durations[4].status, "pending");
  assert.equal(e.ages[0].dimension, "embryo_age");
  assert.equal(e.ages[0].unit, "hpf");
  assert.equal(e.recovery[0].values[0], 48);
});
test("test type requires the current experiment evidence, not days or an introduction citation", () => {
  for (const evidence of [
    null,
    { text: "Earlier work was chronic.", page: 1, scope: "introduction" },
  ])
    assert.equal(
      S.exposure({
        test_type: "chronic",
        study_type_evidence: evidence,
        durations: ["30 d"],
      }).test_type_status,
      "pending",
    );
  assert.equal(
    S.exposure({
      test_type: "acute",
      test_type_evidence: {
        text: "This acute test…",
        page: 3,
        scope: "current_experiment",
      },
    }).test_type,
    "acute",
  );
});
test("plastic material, original name, boundary size and weathering are separate", () => {
  const c = S.classify({
    id: "T1",
    name: "polystyrene microparticles",
    category: "Nanomaterials",
    subcategory: "Nanoplastics",
    particle_size: "diameter 0.9 µm",
    mp: { polymer_type: "PS", weathering: "UV aged" },
  });
  assert.equal(c.main, "플라스틱 입자");
  assert.equal(c.detail, "PS");
  assert.equal(c.size.value, "나노");
  assert.equal(c.original_name, "polystyrene microparticles");
  assert.equal(c.weathering, "UV aged");
  for (const size of ["0.5–1.5 µm", "900 ± 200 nm", "<2 µm", "4–6 mm"])
    assert.equal(
      S.particleSize({ particle_size: size }).status,
      "pending",
      size,
    );
  assert.equal(S.particleSize({ particle_size: "1 µm" }).value, "미세");
  assert.equal(S.particleSize({ particle_size: "5 mm" }).value, "5 mm 이상");
  assert.equal(
    S.particleSize({
      particle_size: "0.9 µm",
      mp: { size_distribution: "0.3–2 µm" },
    }).status,
    "pending",
  );
  assert.equal(
    S.particleSize({
      particle_size: "0.9 µm",
      mp: { size_distribution: "broad distribution" },
    }).status,
    "pending",
  );
  assert.equal(
    S.classify({
      category: "Agrochemicals",
      subtype: "pesticide transformation product",
    }).detail,
    "농약 유래 변환산물",
  );
});
test("CAS review preserves reported number but never treats subtype or a check digit as form verification", () => {
  const paper = S.classify({
    id: "T1",
    name: "Cadmium",
    subtype: "stable isotopes and CdCl2 containing Cd",
    cas: "23100-12-1",
    cas_source: "paper",
  });
  assert.equal(paper.administered_form, null);
  assert.equal(paper.cas_audit.status, "paper_reported_form_missing");
  assert.equal(paper.cas_audit.verified, false);
  const explicit = S.auditCas({
    cas: "120-80-9",
    cas_source: "paper",
    administered_form: "Catechol",
  });
  assert.equal(explicit.format_valid, true);
  assert.equal(explicit.status, "paper_reported_form_unverified");
  assert.equal(explicit.verified, false);
  assert.equal(S.auditCas({ cas: "120-80-8", cas_source: "paper" }).status, "invalid_number");
  assert.equal(S.auditCas({ cas: "NR", cas_source: "unreported" }).status, "unreported_pending");
  assert.equal(S.auditCas({ cas: "120-80-9", cas_source: "external_db" }).status, "candidate_pending");
});
test("graph notes cannot claim completion when series counts disagree", () => {
  const f = {
    label: "Fig. 2",
    structure: {
      truncated: true,
      panels: [
        {
          id: "D",
          notes: "범례의 20개 KEGG 경로를 모두 보존",
          series: Array.from({ length: 12 }, () => ({})),
        },
      ],
    },
  };
  const before = JSON.stringify(f),
    a = S.graphAudit(f);
  assert.equal(a.length, 2);
  assert.equal(a[1].actual, 12);
  assert.equal(a[1].expected, 20);
  assert.equal(JSON.stringify(f), before);
});
test("photo policy rejects illustrations, missing identity and unknown media types", () => {
  assert.equal(
    photoKind({ description: "Scientific illustration of fish" }).image_kind,
    "illustration",
  );
  assert.equal(photoKind({ title: "Fish.jpg" }).image_kind, "unknown");
  assert.equal(
    photoKind({ title: "Not a photograph of fish" }).image_kind,
    "unknown",
  );
  assert.equal(
    photoKind({ categories: ["Category:Photographs of fish"] }).image_kind,
    "photograph",
  );
  const ph = {
    title: "Fish",
    page: "https://example.org/source",
    license: "CC BY",
    license_url: "https://creativecommons.org/licenses/by/4.0/",
    matched_scientific_name: "Test species",
    ...photoKind({ description: "Photograph of Test species" }),
  };
  const species = { scientific_name_reported: "Test species" };
  assert.equal(S.photoEligibility(ph, species).allowed, true);
  assert.equal(
    S.photoEligibility({ ...ph, description: "illustration" }, species).allowed,
    false,
  );
  assert.equal(
    S.photoEligibility({ ...ph, image_kind: "unknown" }, species).allowed,
    false,
  );
  assert.equal(
    S.photoEligibility(ph, { scientific_name_reported: "Other species" })
      .allowed,
    false,
  );
});
test("production uses region-specific common final years, keeps zero and never treats missing as zero", () => {
  const f = {
    capture: {
      year: 2025,
      world: 30,
      korea: 0,
      series: [
        { year: 2023, t: 10, final: true },
        { year: 2024, t: 20, final: true },
      ],
    },
    aquaculture: {
      year: 2024,
      world: 40,
      korea: null,
      series: [
        { year: 2023, t: 25, final: true },
        { year: 2024, t: 40, provisional: true },
      ],
    },
  };
  const p = S.productionSelection(f);
  assert.deepEqual(
    plain(p.records.filter((r) => r.region === "world").map((r) => r.year)),
    [2023, 2023],
  );
  assert.equal(p.records[2].value, 0);
  assert.equal(p.records[3].value, null);
  assert.equal(p.records[0].year_basis, "latest_common_final");
  assert.equal(
    S.productionSelection({
      capture: { year: 2025, world: 3, provisional: true },
    }).records[0].value,
    null,
  );
});
