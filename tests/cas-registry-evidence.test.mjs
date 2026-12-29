import test from "node:test";
import assert from "node:assert/strict";
import { createLookup } from "../server/external-http.mjs";
import {
  lookupChemical,
  chemicalIdentityKey,
} from "../server/providers-chemistry.mjs";
import { lookupCASRegistryEvidence } from "../server/cas-registry-evidence.mjs";
import { createEnricher } from "../server/enrichment.mjs";

const signal = () => new AbortController().signal;
const json = (value, status = 200) =>
  new Response(JSON.stringify(value), { status });
const URLFor = (cas) => `https://commonchemistry.cas.org/detail?cas_rn=${cas}`;
function fixture(cid = 101, cas = "50-00-0", name = "Exact compound") {
  return {
    Record: {
      RecordType: "CID",
      RecordNumber: cid,
      Section: [
        {
          TOCHeading: "Names and Identifiers",
          Section: [
            {
              TOCHeading: "CAS",
              Information: [
                {
                  ReferenceNumber: 7,
                  URL: URLFor(cas),
                  Value: { StringWithMarkup: [{ String: cas }] },
                },
              ],
            },
          ],
        },
      ],
      Reference: [
        {
          ReferenceNumber: 7,
          SourceName: "CAS Common Chemistry",
          SourceID: cas,
          Name: name,
          URL: URLFor(cas),
          LicenseNote: "CC BY-NC 4.0",
          LicenseURL: "https://creativecommons.org/licenses/by-nc/4.0/",
        },
      ],
    },
  };
}
const info = (payload) => payload.Record.Section[0].Section[0].Information[0];
const ref = (payload) => payload.Record.Reference[0];
function fetchFixture(
  payload,
  {
    cid = 101,
    terms = ["Exact compound", "50-00-0", "10099-74-8"],
    seen = [],
  } = {},
) {
  return async (url) => {
    seen.push(url);
    if (url.includes("pug_view")) return json(payload);
    if (url.includes("/synonyms/"))
      return json({
        InformationList: { Information: [{ CID: cid, Synonym: terms }] },
      });
    return json({ PropertyTable: { Properties: [{ CID: cid }] } });
  };
}
async function resolveFixture(payload, options) {
  return lookupChemical(
    { name: "Exact compound", cas: "NR" },
    createLookup(fetchFixture(payload, options), { spacingMs: 0 }),
    signal(),
  );
}

test("one registry-backed candidate retains all ambiguous candidates, NR and blocks follow-up regulation lookups", async () => {
  const reported = {
    name: "Exact compound",
    cas: "NR",
    cas_source: "unreported",
  };
  const original = structuredClone(reported),
    seen = [];
  const enrich = createEnricher(fetchFixture(fixture(), { seen }), {
    spacingMs: 0,
    euLookup: async () => {
      assert.fail("preferred candidate must not trigger regulatory lookup");
    },
  });
  const output = await enrich({ toxicants: [reported] }, signal());
  const mapping = output.casmap[chemicalIdentityKey(reported)];
  assert.deepEqual(reported, original);
  assert.equal(mapping.cas, "");
  assert.equal(mapping.status, "check");
  assert.equal(mapping.match_status, "ambiguous");
  assert.equal(mapping.reason_code, "multiple_cas");
  assert.deepEqual(mapping.candidates, ["50-00-0", "10099-74-8"]);
  assert.equal(mapping.candidate_count, 2);
  assert.equal(mapping.preferred_cas, "50-00-0");
  assert.equal(mapping.registry_evidence.status, "ok");
  assert.equal(mapping.registry_evidence.source, "CAS Common Chemistry");
  assert.match(
    mapping.registry_evidence.source_url,
    /compound\/101\/JSON\?heading=CAS$/,
  );
  assert.equal(
    mapping.registry_evidence.references[0].source_url,
    URLFor("50-00-0"),
  );
  assert.equal(mapping.registry_evidence.references[0].exact_name_match, true);
  assert.equal(
    mapping.registry_evidence.references[0].license_note,
    "CC BY-NC 4.0",
  );
  assert.equal(
    mapping.registry_evidence.references[0].license_url,
    "https://creativecommons.org/licenses/by-nc/4.0/",
  );
  assert.match(mapping.registry_evidence.fetched, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(output.enrich, {});
  assert.deepEqual(output.kosha, {});
  assert.equal(seen.length, 3);
  assert.ok(output.lookups.some((row) => row.preferred_cas === "50-00-0"));
  assert.equal(JSON.stringify(output).includes("_registry_entries"), false);
  assert.equal(JSON.stringify(output).includes('"_names"'), false);
});

test("strict record, join, authority, name and number checks fail without losing original CAS candidates", async (t) => {
  const mutations = [
    [
      "different CID",
      (x) => {
        x.Record.RecordNumber = 102;
      },
      "error",
      "record_mismatch",
    ],
    [
      "CID string",
      (x) => {
        x.Record.RecordNumber = "101";
      },
      "error",
      "record_mismatch",
    ],
    [
      "wrong RecordType",
      (x) => {
        x.Record.RecordType = "SID";
      },
      "error",
      "record_mismatch",
    ],
    [
      "wrong heading",
      (x) => {
        x.Record.Section[0].Section[0].TOCHeading = "CAS-like";
      },
      "notfound",
      "no_registry_source",
    ],
    [
      "missing reference join",
      (x) => {
        info(x).ReferenceNumber = 8;
      },
      "error",
      "reference_mismatch",
    ],
    [
      "string reference",
      (x) => {
        info(x).ReferenceNumber = "7";
      },
      "error",
      "reference_mismatch",
    ],
    [
      "duplicate reference",
      (x) => {
        x.Record.Reference.push({ ...ref(x), SourceName: "Other source" });
      },
      "error",
      "reference_mismatch",
    ],
    [
      "authority suffix",
      (x) => {
        ref(x).SourceName += " elsewhere";
      },
      "notfound",
      "no_registry_source",
    ],
    [
      "authority case",
      (x) => {
        ref(x).SourceName = "cas common chemistry";
      },
      "notfound",
      "no_registry_source",
    ],
    [
      "authority whitespace",
      (x) => {
        ref(x).SourceName += " ";
      },
      "notfound",
      "no_registry_source",
    ],
    [
      "CAS Value mismatch",
      (x) => {
        info(x).Value.StringWithMarkup[0].String = "10099-74-8";
      },
      "ambiguous",
      "identifier_mismatch",
    ],
    [
      "SourceID mismatch",
      (x) => {
        ref(x).SourceID = "10099-74-8";
      },
      "ambiguous",
      "identifier_mismatch",
    ],
    [
      "invalid CAS digit",
      (x) => {
        info(x).Value.StringWithMarkup[0].String = "50-00-1";
      },
      "ambiguous",
      "invalid_cas",
    ],
    [
      "multiple Value CAS",
      (x) => {
        info(x).Value.StringWithMarkup.push({ String: "10099-74-8" });
      },
      "ambiguous",
      "identifier_mismatch",
    ],
    [
      "unrelated name",
      (x) => {
        ref(x).Name = "Another compound";
      },
      "ambiguous",
      "registry_name_mismatch",
    ],
    [
      "partial name",
      (x) => {
        ref(x).Name = "Exact";
      },
      "ambiguous",
      "registry_name_mismatch",
    ],
    [
      "malformed sections",
      (x) => {
        x.Record.Section = {};
      },
      "error",
      "invalid_record",
    ],
    [
      "malformed information",
      (x) => {
        x.Record.Section[0].Section[0].Information = {};
      },
      "error",
      "invalid_record",
    ],
    [
      "malformed values",
      (x) => {
        info(x).Value.StringWithMarkup = { String: "50-00-0" };
      },
      "error",
      "invalid_record",
    ],
  ];
  for (const [label, mutate, status, code] of mutations)
    await t.test(label, async () => {
      const payload = fixture();
      mutate(payload);
      const { casMapping: m, cas } = await resolveFixture(payload);
      assert.equal(m.registry_evidence.status, status);
      assert.equal(m.registry_evidence.reason_code, code);
      assert.ok(m.registry_evidence.reason);
      assert.equal(m.preferred_cas, undefined);
      assert.equal(m.cas, "");
      assert.equal(cas, undefined);
      assert.deepEqual(m.candidates, ["50-00-0", "10099-74-8"]);
      assert.equal(m.status, "check");
    });
});

test("only the exact official URL for the same CAS can support a preferred candidate", async (t) => {
  for (const url of [
    "http://commonchemistry.cas.org/detail?cas_rn=50-00-0",
    "https://commonchemistry.cas.org.evil.example/detail?cas_rn=50-00-0",
    "https://example.com/detail?cas_rn=50-00-0",
    "https://user@commonchemistry.cas.org/detail?cas_rn=50-00-0",
    "https://commonchemistry.cas.org:8443/detail?cas_rn=50-00-0",
    "https://commonchemistry.cas.org/detail?cas_rn=50-00-0&cas_rn=10099-74-8",
    "https://commonchemistry.cas.org/detail?cas_rn=10099-74-8",
  ])
    await t.test(url, async () => {
      const payload = fixture();
      ref(payload).URL = url;
      const m = (await resolveFixture(payload)).casMapping;
      assert.equal(m.preferred_cas, undefined);
      assert.equal(m.registry_evidence.reason_code, "invalid_registry_url");
      assert.equal(m.registry_evidence.references[0].source_url, "");
    });
  const payload = fixture();
  info(payload).URL = URLFor("10099-74-8");
  assert.equal(
    (await resolveFixture(payload)).casMapping.registry_evidence.reason_code,
    "invalid_registry_url",
  );
});

test("an authority CAS outside the original candidates or two different authority CAS are never selected", async () => {
  const outside = fixture(101, "7439-92-1");
  assert.equal(
    (await resolveFixture(outside)).casMapping.registry_evidence.reason_code,
    "registry_candidate_mismatch",
  );
  const two = fixture(),
    second = fixture(101, "10099-74-8");
  const secondInfo = info(second),
    secondRef = ref(second);
  secondInfo.ReferenceNumber = secondRef.ReferenceNumber = 8;
  two.Record.Section[0].Section[0].Information.push(secondInfo);
  two.Record.Reference.push(secondRef);
  const result = await resolveFixture(two);
  assert.equal(result.casMapping.preferred_cas, undefined);
  assert.equal(
    result.casMapping.registry_evidence.reason_code,
    "multiple_registry_cas",
  );
  assert.equal(result.casMapping.registry_evidence.references.length, 2);
});

test("missing source and upstream errors remain distinct and cancellation propagates", async () => {
  for (const [status, expected] of [
    [404, "notfound"],
    [503, "error"],
  ]) {
    const lookup = createLookup(async () => json({}, status), { spacingMs: 0 });
    const result = await lookupCASRegistryEvidence(
      { cid: 101, candidates: ["50-00-0"], matchesName: () => true },
      lookup,
      signal(),
    );
    assert.equal(result.status, expected);
    assert.equal(result.preferred_cas, undefined);
    assert.ok(result.reason);
    assert.deepEqual(result.references, []);
  }
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    lookupCASRegistryEvidence(
      { cid: 101 },
      createLookup(() => assert.fail("cancelled")),
      controller.signal,
    ),
    { name: "AbortError" },
  );
});

test("CID source cache never caches candidate-list or exact-name decisions", async () => {
  let requests = 0;
  const lookup = createLookup(
    async () => {
      requests++;
      return json(fixture());
    },
    { spacingMs: 0 },
  );
  const parameters = {
    cid: 101,
    candidates: ["50-00-0", "10099-74-8"],
    matchesName: (name) => name === "Exact compound",
  };
  const first = await lookupCASRegistryEvidence(parameters, lookup, signal());
  const differentName = await lookupCASRegistryEvidence(
    { ...parameters, matchesName: () => false },
    lookup,
    signal(),
  );
  const differentCandidates = await lookupCASRegistryEvidence(
    { ...parameters, candidates: ["10099-74-8"] },
    lookup,
    signal(),
  );
  assert.equal(requests, 1);
  assert.equal(first.preferred_cas, "50-00-0");
  assert.equal(differentName.preferred_cas, undefined);
  assert.equal(differentName.reason_code, "registry_name_mismatch");
  assert.equal(differentCandidates.preferred_cas, undefined);
  assert.equal(differentCandidates.reason_code, "registry_candidate_mismatch");
  assert.equal(differentName.cache_hit, true);
  assert.equal(first.references[0].exact_name_match, true);
});

test("name/subtype mismatch or multiple CID never requests CAS registry data", async () => {
  for (const variant of ["name", "subtype", "cid"]) {
    const seen = [];
    const fetcher = async (url) => {
      seen.push(url);
      if (url.includes("pug_view")) assert.fail("registry call must be gated");
      if (url.includes("/synonyms/")) {
        const cid = Number(url.match(/\/cid\/(\d+)\//)[1]);
        return json({
          InformationList: {
            Information: [
              {
                CID: cid,
                Synonym: [
                  variant === "name"
                    ? "Other name"
                    : variant === "subtype"
                      ? "Ca2+"
                      : "Exact compound",
                  "50-00-0",
                  "10099-74-8",
                ],
              },
            ],
          },
        });
      }
      return json({
        PropertyTable: {
          Properties:
            variant === "cid" ? [{ CID: 101 }, { CID: 102 }] : [{ CID: 101 }],
        },
      });
    };
    const toxicant =
      variant === "subtype"
        ? { name: "Ca2+", subtype: "water calcium ion", cas: "NR" }
        : { name: "Exact compound", cas: "NR" };
    const result = await lookupChemical(
      toxicant,
      createLookup(fetcher, { spacingMs: 0 }),
      signal(),
    );
    assert.equal(result.casMapping.preferred_cas, undefined);
    assert.equal(result.casMapping.registry_evidence, undefined);
    assert.equal(result.cas, undefined);
    assert.ok(!seen.some((url) => url.includes("pug_view")));
  }
});

test("the three observed formula/ion cases use generic registry checks and keep their original candidates", async () => {
  // 2026-12-28 공개 PubChem 응답의 이름·후보·원출처 참조를 축약한 회귀 사례입니다.
  for (const example of [
    {
      cid: 1118,
      name: "H2SO4",
      subtype: "acid",
      registryName: "Sulfuric acid",
      candidates: ["7664-93-9", "12772-98-4"],
    },
    {
      cid: 271,
      name: "Ca2+",
      subtype: "water calcium ion",
      registryName: "Calcium(2+)",
      candidates: ["14127-61-8", "11079-03-1", "125302-08-1"],
      otherName: "calcium ion",
    },
    {
      cid: 222,
      name: "NH3",
      subtype: "base",
      registryName: "Ammonia",
      candidates: ["7664-41-7", "82168-61-4", "8007-57-6"],
    },
  ]) {
    const input = {
      name: example.name,
      subtype: example.subtype,
      cas: "NR",
      cas_source: "unreported",
    };
    const result = await lookupChemical(
      input,
      createLookup(
        fetchFixture(
          fixture(example.cid, example.candidates[0], example.registryName),
          {
            cid: example.cid,
            terms: [
              example.name,
              example.registryName,
              ...(example.otherName ? [example.otherName] : []),
              ...example.candidates,
            ],
          },
        ),
        { spacingMs: 0 },
      ),
      signal(),
    );
    assert.equal(result.casMapping.preferred_cas, example.candidates[0]);
    assert.deepEqual(result.casMapping.candidates, example.candidates);
    assert.equal(result.casMapping.cas, "");
    assert.equal(result.casMapping.match_status, "ambiguous");
    assert.equal(result.cas, undefined);
    assert.equal(input.cas, "NR");
  }
});

test("reported CAS and unique-CAS exact synonym paths do not request optional registry evidence", async () => {
  for (const reported of [
    { name: "Exact compound", cas: "NR" },
    { name: "Exact compound", cas: "50-00-0", cas_source: "paper" },
  ]) {
    const seen = [];
    const result = await lookupChemical(
      reported,
      createLookup(
        fetchFixture(fixture(), {
          seen,
          terms: ["Exact compound", "50-00-0"],
        }),
        { spacingMs: 0 },
      ),
      signal(),
    );
    assert.equal(result.cas, "50-00-0");
    assert.equal(result.casMapping?.registry_evidence, undefined);
    assert.ok(!seen.some((url) => url.includes("heading=CAS")));
  }
});
