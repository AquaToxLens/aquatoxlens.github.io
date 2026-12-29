import test from "node:test";
import assert from "node:assert/strict";
import { createEnricher } from "../server/enrichment.mjs";
import { parseSpeciesName } from "../server/providers-biodiversity.mjs";

const name = "Mytilus trossulus";
const reported = `${name} (Gould, 1850)`;
const json = (value) => new Response(JSON.stringify(value));
const wormsRow = (authority = "Gould, 1850", id = 140467) => ({
  AphiaID: id, valid_AphiaID: id, scientificname: name, valid_name: name,
  authority, valid_authority: authority, status: "accepted", isMarine: 1,
});
const gbifUsage = (authorship = "Gould, 1850", key = 2284832) => ({
  key, canonicalName: name, authorship, rank: "SPECIES",
});
function fixture({ worms = [wormsRow()], gbif = gbifUsage(), alternatives = [] } = {}) {
  const requests = [], references = [];
  const enrich = createEnricher(async (url) => {
    requests.push(url);
    if (url.includes("marinespecies")) return json(worms);
    if (url.includes("/v2/species/match")) return json({
      usage: gbif, diagnostics: { matchType: gbif ? "EXACT" : "NONE", confidence: 100, alternatives },
    });
    if (url.includes("/occurrence/search")) return json({ count: 0, results: [] });
    if (url.includes("api.obis.org")) return json({ records: 0, datasets: 0 });
    if (url.includes("en.wikipedia.org")) return json({ query: { pages: [] } });
    throw Error(`Unexpected mocked request: ${new URL(url).hostname}`);
  }, {
    spacingMs: 0,
    referenceLookup: async (query, _signal, options) => {
      references.push({ query, options });
      return { data: { fao: { scientific_name_reported: query, status: "ok" } }, lookups: [] };
    },
  });
  return { enrich, requests, references };
}
const input = (scientific_name) => ({ organisms: [{ scientific_name }] });
const resultSpecies = (output, original = reported) => output.species[original.toLowerCase()];

// 실제 068 논문의 표기: 원본을 고치지 않고 조회어만 분리합니다.
test("authority parser preserves original text and bounds binomial/trinomial suffix parsing", () => {
  assert.deepEqual(parseSpeciesName(reported), { reported, query: name, authority: "(Gould, 1850)" });
  assert.equal(parseSpeciesName(`${name} (Gould,1850)`).authority, "(Gould,1850)");
  assert.equal(parseSpeciesName("Salmo trutta fario (Linnaeus, 1758)").query, "Salmo trutta fario");
  assert.equal(parseSpeciesName("Danio rerio").query, "Danio rerio");
  assert.deepEqual(parseSpeciesName("Mytilus (Mytilus) trossulus"), {
    reported: "Mytilus (Mytilus) trossulus",
    query: "Mytilus (Mytilus) trossulus",
    authority: "",
  });
  for (const invalid of ["NR", "Mytilus trossulus (Gould, 1850", "Mytilus trossulus, 1850", "M. trossulus (Gould, 1850)", `${name} (Gould, 1850); other species`, "A".repeat(151)])
    assert.equal(parseSpeciesName(invalid), null, invalid);
});

test("matching authority enriches by canonical name while preserving input and original map key", async () => {
  const f = fixture(), data = input(reported), before = structuredClone(data);
  const out = await f.enrich(data), species = resultSpecies(out);
  assert.deepEqual(data, before);
  assert.equal(species.status, "ok");
  assert.equal(species.scientific_name_reported, reported);
  assert.equal(species.scientific_name_query, name);
  assert.equal(species.reported_authority, "(Gould, 1850)");
  assert.equal(species.authority_match_status, "matched");
  assert.equal(species.accepted_scientific_name, name);
  assert.equal(out.species[name.toLowerCase()], undefined);
  assert.match(decodeURIComponent(f.requests.find(x => x.includes("marinespecies"))), /AphiaRecordsByName\/Mytilus trossulus\?/);
  assert.equal(f.references[0].query, name);
  assert.equal(species.fao.scientific_name_reported, reported);
  assert.equal(species.fao.scientific_name_query, name);
  assert.equal(species.obis.status, "ok");
  assert.equal(species.gbif.occurrence.records, 0);
});

test("068 source surname and year allow only omitted initials on sole exact provider records", async () => {
  const f = fixture({
    worms: [wormsRow("A. A. Gould, 1850", 140482)],
    gbif: gbifUsage("A.Gould, 1850", 2285681),
  });
  const data = input(reported), before = structuredClone(data);
  const out = await f.enrich(data), species = resultSpecies(out);
  assert.deepEqual(data, before);
  assert.equal(species.status, "ok");
  assert.equal(species.reported_authority, "(Gould, 1850)");
  assert.equal(species.worms.aphia_id, 140482);
  assert.equal(species.gbif.taxon_key, 2285681);
  assert.deepEqual(species.authority_match_evidence, [
    { provider: "WoRMS", match_basis: "reported initials omitted; same surname and year" },
    { provider: "GBIF", match_basis: "reported initials omitted; same surname and year" },
  ]);
  assert.equal(f.references[0].query, name);
});

test("omitted-initial matching does not ignore reported initials, surname, year, full names or multiple authors", async () => {
  for (const [sourceAuthority, providerAuthority] of [
    ["A. Gould, 1850", "A. A. Gould, 1850"],
    ["A. Gould, 1850", "B. Gould, 1850"],
    ["Gould, 1850", "A. Smith, 1850"],
    ["Gould, 1850", "A. Gould, 1851"],
    ["Gould, 1850", "A. Gould, 1850a"],
    ["Gould, 1850", "Augustus Gould, 1850"],
    ["Gould, 1850", "A. Gould & Smith, 1850"],
  ]) {
    const original = `${name} (${sourceAuthority})`;
    const f = fixture({ worms: [wormsRow(providerAuthority)], gbif: gbifUsage(providerAuthority) });
    const species = resultSpecies(await f.enrich(input(original)), original);
    assert.equal(species.status, "ambiguous", `${sourceAuthority} vs ${providerAuthority}`);
    assert.equal(f.references.length, 0);
  }
});

test("omitted initials cannot disambiguate either provider's multiple exact candidates", async () => {
  for (const options of [
    { worms: [wormsRow("A. Gould, 1850"), wormsRow("B. Gould, 1850", 999)], gbif: gbifUsage("A.Gould, 1850") },
    { worms: [wormsRow("A. Gould, 1850")], gbif: gbifUsage("A.Gould, 1850"), alternatives: [{ usage: gbifUsage("B. Gould, 1850", 999), diagnostics: { matchType: "EXACT", confidence: 90 } }] },
  ]) {
    const f = fixture(options), species = resultSpecies(await f.enrich(input(reported)));
    assert.equal(species.status, "ambiguous");
    assert.equal(species.authority_match_status, "unverified");
    assert.equal(f.references.length, 0);
  }
});

test("missing or conflicting provider authorship cannot silently attach reference or occurrence data", async () => {
  for (const options of [
    { worms: [wormsRow("Smith, 1850")] },
    { gbif: gbifUsage("Gould, 1851") },
    { gbif: gbifUsage("") },
  ]) {
    const f = fixture(options), out = await f.enrich(input(reported)), species = resultSpecies(out);
    assert.equal(species.status, "ambiguous");
    assert.equal(species.authority_match_status, "unverified");
    assert.equal(species.accepted_scientific_name, "");
    assert.equal(species.worms, undefined);
    assert.equal(species.fao, undefined);
    assert.equal(species.gbif.occurrence, undefined);
    assert.equal(species.kosis.status, "skipped");
    assert.equal(f.references.length, 0);
    assert.equal(f.requests.some(url => /occurrence|wikipedia|obis/.test(url)), false);
    assert.equal(out.lookups.find(x => x.provider === "FAO ASFIS/FishStat").status, "skipped");
  }
});

test("multiple exact candidates stay ambiguous even when a selected author matches", async () => {
  for (const options of [
    { worms: [wormsRow(), wormsRow("Smith, 1850", 999)] },
    { alternatives: [{ usage: gbifUsage("Smith, 1850", 999), diagnostics: { matchType: "EXACT", confidence: 100 } }] },
  ]) {
    const f = fixture(options), species = resultSpecies(await f.enrich(input(reported)));
    assert.equal(species.status, "ambiguous");
    assert.equal(f.references.length, 0);
    assert.equal(species.photo, undefined);
  }
});

test("GBIF-only exact match still requires the reported author before linking downstream data", async () => {
  const f = fixture({ worms: [] });
  const species = resultSpecies(await f.enrich(input(reported)));
  assert.equal(species.status, "ok");
  assert.equal(species.authority_match_status, "matched");
  assert.equal(species.gbif.status, "ok");
  assert.equal(species.obis.status, "skipped");
  assert.equal(f.references[0].query, name);
});

test("canonical WoRMS cache is rechecked for each authority without cross-request contamination", async () => {
  for (const order of [
    [reported, `${name} (Smith, 1850)`, name],
    [`${name} (Smith, 1850)`, reported, name],
  ]) {
    const f = fixture();
    for (const original of order) {
      const out = await f.enrich(input(original)), species = resultSpecies(out, original);
      assert.equal(species.status, original.includes("Smith") ? "ambiguous" : "ok");
      assert.equal(species.scientific_name_reported, original);
      if (original.includes("Smith")) assert.equal(species.fao, undefined);
    }
    assert.equal(f.requests.filter(url => url.includes("marinespecies")).length, 1);
  }
});

test("plain names retain existing exact matching when providers omit authority", async () => {
  const f = fixture({ worms: [wormsRow("")], gbif: gbifUsage("") });
  const species = resultSpecies(await f.enrich(input(name)), name);
  assert.equal(species.status, "ok");
  assert.equal(species.authority_match_status, undefined);
  assert.equal(f.references[0].query, name);
});

test("unparseable authority input is skipped without requests or source mutation", async () => {
  const f = fixture(), data = input(`${name} (Gould, 1850; unknown)`), before = structuredClone(data);
  const out = await f.enrich(data);
  assert.deepEqual(data, before);
  assert.deepEqual(out.species, {});
  assert.equal(out.lookups.find(x => x.provider === "WoRMS").status, "skipped");
  assert.equal(f.requests.length, 0);
  assert.equal(f.references.length, 0);
});
