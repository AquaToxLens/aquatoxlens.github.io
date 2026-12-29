import test from "node:test";
import assert from "node:assert/strict";
import { createEnricher } from "../server/enrichment.mjs";
import {
  lookupChemical,
  chemicalIdentityKey,
} from "../server/providers-chemistry.mjs";
import { createLookup } from "../server/external-http.mjs";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status });
const signal = () => new AbortController().signal;

function fixtureFetch(query, synonyms, seen, cid = 1) {
  return async (url) => {
    seen.push(url);
    if (url.includes("pug_view")) return json({}, 404);
    if (url.includes("/synonyms/"))
      return json({
        InformationList: { Information: [{ CID: cid, Synonym: synonyms }] },
      });
    assert.equal(
      decodeURIComponent(new URL(url).pathname)
        .split("/name/")[1]
        ?.split("/property/")[0],
      query,
    );
    return json({ PropertyTable: { Properties: [{ CID: cid }] } });
  };
}

test("a broader microcystin subtype cannot replace the original LR congener or drive family-CAS regulations", async () => {
  const input = {
    name: "Microcystin-LR",
    subtype: "microcystin",
    cas: "NR",
    cas_source: "unreported",
  };
  const original = structuredClone(input),
    seen = [],
    regulatoryCAS = [];
  const enrich = createEnricher(
    fixtureFetch("Microcystin-LR", ["Microcystin-LR", "101043-37-2"], seen),
    {
      spacingMs: 0,
      euLookup: async (cas) => {
        regulatoryCAS.push(cas);
        return { data: {}, lookups: [] };
      },
    },
  );
  const result = await enrich({ toxicants: [input] }, signal());
  const mapping = result.casmap[chemicalIdentityKey(input)];
  assert.deepEqual(input, original);
  assert.equal(mapping.identity_query, "Microcystin-LR");
  assert.equal(mapping.identity_basis, "reported_name");
  assert.equal(mapping.cas, "101043-37-2");
  assert.equal(mapping.status, "confirmed");
  assert.deepEqual(regulatoryCAS, ["101043-37-2"]);
  assert.equal(result.enrich["77238-39-2"], undefined);
  assert.ok(
    !seen.some((url) => decodeURIComponent(url).includes("/name/microcystin/")),
  );
});

test("PubChem family synonyms cannot confirm a named congener even if they return one valid CAS", async () => {
  const seen = [],
    regulatoryCAS = [];
  const enrich = createEnricher(
    fixtureFetch("Microcystin-LR", ["Microcystin", "77238-39-2"], seen),
    {
      spacingMs: 0,
      euLookup: async (cas) => {
        regulatoryCAS.push(cas);
        return { data: {}, lookups: [] };
      },
    },
  );
  const result = await enrich(
    {
      toxicants: [
        { name: "Microcystin-LR", subtype: "Microcystins", cas: "NR" },
      ],
    },
    signal(),
  );
  assert.equal(result.casmap["microcystin-lr"].status, "check");
  assert.equal(result.casmap["microcystin-lr"].reason_code, "name_mismatch");
  assert.deepEqual(result.casmap["microcystin-lr"].candidates, ["77238-39-2"]);
  assert.deepEqual(regulatoryCAS, []);
  assert.deepEqual(result.enrich, {});
});

test("exact reported salts and hydrates remain selected in either field without stripping identity", async () => {
  for (const [name, subtype, query] of [
    ["lead", "Lead (II) nitrate", "Lead (II) nitrate"],
    ["Lead (II) nitrate", "lead", "Lead (II) nitrate"],
    [
      "Cadmium chloride",
      "Cadmium chloride dihydrate",
      "Cadmium chloride dihydrate",
    ],
    [
      "Cadmium chloride dihydrate",
      "Cadmium chloride",
      "Cadmium chloride dihydrate",
    ],
    ["Microcystin", "Microcystin-LR", "Microcystin-LR"],
    ["α-endosulfan", "endosulfan", "α-endosulfan"],
    ["polystyrene nanoplastics", "polystyrene", "polystyrene nanoplastics"],
  ]) {
    const seen = [];
    const result = await lookupChemical(
      { name, subtype, cas: "NR" },
      createLookup(fixtureFetch(query, [query], seen), { spacingMs: 0 }),
      signal(),
    );
    assert.equal(result.casMapping.identity_query, query);
    assert.equal(result.casMapping.reason_code, "no_cas");
    assert.equal(result.cas, undefined);
    assert.equal(seen.length, 2);
  }
});

test("unrelated or contradictory variants are not silently selected by subtype priority", async () => {
  for (const [name, subtype] of [
    ["H2SO4", "HCl"],
    ["H2SO4", "hydrochloric acid"],
    ["Microcystin-LA", "Microcystin-LR analogue"],
    ["Microcystin-LR", "Microcystin-LA"],
    ["Lead(II) nitrate", "Lead(II) chloride"],
    ["α-endosulfan", "β-endosulfan"],
    ["methylmercury", "mercury"],
  ]) {
    const result = await lookupChemical(
      { name, subtype, cas: "NR" },
      async () => {
        throw new Error(
          "conflicting identity must not call external providers",
        );
      },
      signal(),
    );
    assert.equal(result.casMapping.reason_code, "conflicting_reported_names");
    assert.equal(result.casMapping.status, "check");
    assert.equal(result.cas, undefined);
  }
});

test("an acid class descriptor preserves H2SO4 and both CAS candidates without regulatory lookup", async () => {
  const input = {
    name: "H2SO4",
    subtype: "acid",
    cas: "NR",
    cas_source: "unreported",
  };
  const original = structuredClone(input),
    seen = [];
  // 공개 PubChem CID 1118의 정확 동의어와 복수 CAS를 재현합니다.
  const result = await createEnricher(
    fixtureFetch("H2SO4", ["H2SO4", "7664-93-9", "12772-98-4"], seen, 1118),
    {
      spacingMs: 0,
      euLookup: async () => {
        throw new Error("multiple CAS candidates must not drive regulations");
      },
    },
  )({ toxicants: [input] }, signal());
  const mapping = result.casmap[chemicalIdentityKey(input)];
  assert.deepEqual(input, original);
  assert.equal(mapping.identity_query, "H2SO4");
  assert.equal(mapping.identity_basis, "reported_name");
  assert.equal(mapping.reason_code, "multiple_cas");
  assert.equal(mapping.status, "check");
  assert.equal(mapping.cas, "");
  assert.equal(mapping.candidate_count, 2);
  assert.deepEqual(mapping.candidates, ["7664-93-9", "12772-98-4"]);
  assert.ok(mapping.candidate_details.every((item) => item.exact_name_match));
  assert.deepEqual(result.enrich, {});
  assert.deepEqual(result.kosha, {});
  assert.equal(mapping.registry_evidence.status, "notfound");
  assert.equal(mapping.preferred_cas, undefined);
  assert.equal(seen.length, 3);
});

test("acid and base class words still require the exact reported compound synonym", async () => {
  for (const [name, subtype] of [
    ["H2SO4", "acid"],
    ["H2SO4", "acids"],
    ["NaOH", "base"],
    ["NaOH", "bases"],
  ]) {
    const seen = [];
    const result = await lookupChemical(
      { name, subtype, cas: "NR" },
      createLookup(
        fixtureFetch(name, ["Unrelated compound", "7664-93-9"], seen),
        {
          spacingMs: 0,
        },
      ),
      signal(),
    );
    assert.equal(result.casMapping.identity_query, name);
    assert.equal(result.casMapping.reason_code, "name_mismatch");
    assert.equal(result.casMapping.status, "check");
    assert.equal(result.cas, undefined);
    assert.equal(seen.length, 2);
  }
});

test("aqueous Ca2+ keeps its charge and verifies both names before showing all three CAS candidates", async () => {
  const input = {
    name: "Ca2+",
    subtype: "water calcium ion",
    cas: "NR",
    cas_source: "unreported",
  };
  const before = structuredClone(input),
    seen = [];
  const result = await createEnricher(
    fixtureFetch(
      "Ca2+",
      ["Ca2+", "calcium ion", "14127-61-8", "11079-03-1", "125302-08-1"],
      seen,
      271,
    ),
    {
      spacingMs: 0,
      euLookup: async () => {
        throw new Error("ambiguous ion must not drive CAS regulations");
      },
    },
  )({ toxicants: [input] }, signal());
  const mapping = result.casmap[chemicalIdentityKey(input)];
  assert.deepEqual(input, before);
  assert.equal(mapping.identity_query, "Ca2+");
  assert.equal(mapping.subtype_query, "calcium ion");
  assert.equal(mapping.status, "check");
  assert.equal(mapping.cas, "");
  assert.deepEqual(mapping.candidates, [
    "14127-61-8",
    "11079-03-1",
    "125302-08-1",
  ]);
  assert.ok(mapping.candidate_details.every((row) => row.exact_name_match));
  assert.equal(result.lookups[1].exact_subtype_match, true);
  assert.deepEqual(result.enrich, {});
  assert.equal(mapping.registry_evidence.status, "notfound");
  assert.equal(mapping.preferred_cas, undefined);
  assert.equal(seen.length, 3);
});

test("cached ion synonyms cannot validate a different subtype or a different charge", async () => {
  const seen = [];
  const lookup = createLookup(
    fixtureFetch("Ca2+", ["Ca2+", "calcium ion", "14127-61-8"], seen, 271),
    { spacingMs: 0 },
  );
  const first = await lookupChemical(
    { name: "Ca2+", subtype: "water calcium ion", cas: "NR" },
    lookup,
    signal(),
  );
  assert.equal(first.cas, "14127-61-8");
  const conflicting = await lookupChemical(
    { name: "Ca2+", subtype: "water sodium ion", cas: "NR" },
    lookup,
    signal(),
  );
  assert.equal(seen.length, 2);
  assert.equal(conflicting.cas, undefined);
  assert.equal(conflicting.casMapping.reason_code, "name_mismatch");
  assert.equal(conflicting.lookups[1].exact_reported_name_match, true);
  assert.equal(conflicting.lookups[1].exact_subtype_match, false);
  const wrongCharge = await lookupChemical(
    { name: "Ca+", subtype: "water calcium ion", cas: "NR" },
    createLookup(
      fixtureFetch("Ca+", ["Ca2+", "calcium ion", "14127-61-8"], []),
      { spacingMs: 0 },
    ),
    signal(),
  );
  assert.equal(wrongCharge.cas, undefined);
  assert.equal(wrongCharge.casMapping.reason_code, "name_mismatch");
});

test("a medium descriptor never strips a salt or neutral element into an ionic identity", async () => {
  for (const [name, subtype] of [
    ["Ca", "water calcium ion"],
    ["Ca2+", "water calcium chloride"],
    ["Ca2+", "calcium chloride"],
    ["Ca2+", "water mixed calcium and sodium ions"],
  ]) {
    const result = await lookupChemical(
      { name, subtype, cas: "NR" },
      async () => {
        throw new Error("unclear salt or mixture must not be queried");
      },
      signal(),
    );
    assert.equal(result.cas, undefined);
    assert.equal(result.casMapping.status, "check");
  }
});

test("failed specific-name lookups never retry a broader family or parent compound", async () => {
  for (const input of [
    { name: "Microcystin-LR", subtype: "microcystin" },
    { name: "Cadmium chloride dihydrate", subtype: "Cadmium chloride" },
  ]) {
    const seen = [];
    const result = await lookupChemical(
      input,
      createLookup(
        async (url) => {
          seen.push(url);
          return json({}, 404);
        },
        { spacingMs: 0 },
      ),
      signal(),
    );
    assert.equal(result.casMapping.identity_query, input.name);
    assert.equal(result.casMapping.match_status, "notfound");
    assert.equal(seen.length, 1);
    assert.ok(decodeURIComponent(seen[0]).includes(`/name/${input.name}/`));
  }
});

test("a selenium-source class description preserves the reported sodium selenite identity", async () => {
  const input = {
    name: "sodium selenite",
    subtype: "inorganic Se source",
    cas: "NR",
    cas_source: "unreported",
  };
  const original = structuredClone(input),
    seen = [],
    regulatoryCAS = [];
  const result = await createEnricher(
    fixtureFetch("sodium selenite", ["sodium selenite", "10102-18-8"], seen),
    {
      spacingMs: 0,
      euLookup: async (cas) => {
        regulatoryCAS.push(cas);
        return { data: {}, lookups: [] };
      },
    },
  )({ toxicants: [input] }, signal());
  const mapping = result.casmap[chemicalIdentityKey(input)];
  assert.deepEqual(input, original);
  assert.equal(mapping.identity_query, "sodium selenite");
  assert.equal(mapping.identity_basis, "reported_name_with_class_descriptor");
  assert.match(mapping.identity_note, /공급원 분류 설명/);
  assert.equal(mapping.cas, "10102-18-8");
  assert.equal(mapping.status, "confirmed");
  assert.deepEqual(regulatoryCAS, ["10102-18-8"]);
  assert.ok(
    !seen.some((url) =>
      decodeURIComponent(url).includes("/name/inorganic Se source/"),
    ),
  );
});

test("a source class description still requires an exact compound synonym instead of selenium CAS", async () => {
  const seen = [];
  const result = await lookupChemical(
    {
      name: "sodium selenite",
      subtype: "inorganic selenium source",
      cas: "NR",
    },
    createLookup(
      fixtureFetch("sodium selenite", ["Selenium", "7782-49-2"], seen),
      { spacingMs: 0 },
    ),
    signal(),
  );
  assert.equal(result.casMapping.reason_code, "name_mismatch");
  assert.equal(result.casMapping.status, "check");
  assert.equal(result.cas, undefined);
});

test("source suffixes attached to chemical names are never stripped or ignored as class descriptions", async () => {
  for (const [name, subtype] of [
    ["lead", "lead nitrate source"],
    ["sodium selenite", "sodium selenite source"],
  ]) {
    const seen = [];
    const result = await lookupChemical(
      { name, subtype, cas: "NR" },
      createLookup(fixtureFetch(subtype, [name, "10102-18-8"], seen), {
        spacingMs: 0,
      }),
      signal(),
    );
    assert.equal(result.casMapping.identity_query, subtype);
    assert.equal(result.casMapping.reason_code, "name_mismatch");
    assert.equal(result.cas, undefined);
  }
  const unrelated = await lookupChemical(
    { name: "lead nitrate", subtype: "inorganic Se source", cas: "NR" },
    async () => {
      throw new Error("an unrelated source classification must not be ignored");
    },
    signal(),
  );
  assert.equal(unrelated.casMapping.reason_code, "conflicting_reported_names");
});

test("selenium-enriched yeast and Selsaf cannot acquire a single constituent CAS", async () => {
  for (const [name, subtype] of [
    ["Se-enriched yeast Selsaf", "organic Se-enriched yeast"],
    ["Se-enriched yeast Selsaf", "organic Se source"],
    ["selenized yeast", "organic selenium source"],
    ["selenium-enriched yeast", "selenium-enriched yeast"],
    ["Selsaf", "NR"],
  ]) {
    const result = await createEnricher(
      async () => {
        throw new Error(
          "mixture must not call PubChem or regulatory providers",
        );
      },
      {
        spacingMs: 0,
        euLookup: async () => {
          throw new Error(
            "mixture must not query EU regulation by constituent CAS",
          );
        },
      },
    )(
      { toxicants: [{ name, subtype, cas: "NR", cas_source: "unreported" }] },
      signal(),
    );
    const mapping = result.casmap[chemicalIdentityKey({ name, subtype })];
    assert.equal(mapping.status, "check");
    assert.equal(mapping.reason_code, "ambiguous_form");
    assert.equal(mapping.cas, "");
    assert.deepEqual(mapping.candidates, []);
    assert.deepEqual(result.enrich, {});
    assert.deepEqual(result.kosha, {});
  }
});

test("waterborne exposure prefixes are separated without removing explicit salt, hydrate or particle identity", async () => {
  for (const [name, subtype, query] of [
    ["waterborne zinc", "zinc", "zinc"],
    ["waterborne zinc", "zinc chloride", "zinc chloride"],
    [
      "zinc",
      "water-borne zinc sulfate heptahydrate",
      "zinc sulfate heptahydrate",
    ],
    [
      "waterborne zinc oxide nanoparticles",
      "zinc oxide",
      "zinc oxide nanoparticles",
    ],
  ]) {
    const input = { name, subtype, cas: "NR" },
      before = structuredClone(input),
      seen = [];
    const result = await lookupChemical(
      input,
      createLookup(fixtureFetch(query, [query], seen), { spacingMs: 0 }),
      signal(),
    );
    assert.deepEqual(input, before);
    assert.equal(result.casMapping.identity_query, query);
    assert.match(result.casMapping.identity_note, /노출 경로/);
    assert.equal(result.casMapping.reason_code, "no_cas");
    assert.equal(seen.length, 2);
  }
});

test("waterborne stripping never resolves conflicting salts or fabricates CAS from a broader synonym", async () => {
  const result = await lookupChemical(
    { name: "waterborne zinc chloride", subtype: "zinc sulfate", cas: "NR" },
    async () => {
      throw Error("must not query conflicting identities");
    },
    signal(),
  );
  assert.equal(result.casMapping.reason_code, "conflicting_reported_names");
  assert.equal(result.cas, undefined);
  const seen = [];
  const mismatch = await lookupChemical(
    { name: "waterborne zinc sulfate", subtype: "zinc", cas: "NR" },
    createLookup(fixtureFetch("zinc sulfate", ["zinc", "7440-66-6"], seen), {
      spacingMs: 0,
    }),
    signal(),
  );
  assert.equal(mismatch.casMapping.reason_code, "name_mismatch");
  assert.equal(mismatch.cas, undefined);
  assert.equal(mismatch.casMapping.identity_query, "zinc sulfate");
});
