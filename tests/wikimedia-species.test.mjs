import test from "node:test";
import assert from "node:assert/strict";
import { createLookup } from "../server/external-http.mjs";
import { lookupWikimediaSpecies } from "../server/providers-wikimedia.mjs";
import { createEnricher } from "../server/enrichment.mjs";
import { lookupSpecies } from "../server/providers-biodiversity.mjs";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status });
const signal = () => new AbortController().signal;
const claim = (value) => ({
  rank: "normal",
  mainsnak: { snaktype: "value", datavalue: { value } },
});
const image = (file, metadata = {}) => ({
  ns: 6,
  title: `File:${file}`,
  imageinfo: [
    {
      width: 400,
      height: 200,
      mime: "image/png",
      url: `https://upload.wikimedia.org/wikipedia/commons/a/ab/${file}`,
      descriptionurl: `https://commons.wikimedia.org/wiki/File:${file}`,
      extmetadata: {
        ImageDescription: { value: "Photograph of the identified species" },
        Artist: { value: "<b>Photo Author</b>" },
        Credit: { value: "<a href='https://example.org'>Source Institute</a>" },
        LicenseShortName: { value: "CC BY-SA 4.0" },
        LicenseUrl: { value: "https://creativecommons.org/licenses/by-sa/4.0" },
        Copyrighted: { value: "True" },
        ...metadata,
      },
    },
  ],
});
function fixture({
  taxon = "Anoplopoma fimbria",
  rank = "Q7432",
  metadata,
  pages,
  error,
} = {}) {
  return async (url) => {
    const host = new URL(url).hostname;
    if (host === "en.wikipedia.org")
      return json({
        query: {
          pages: [
            {
              ns: 0,
              title: "Sablefish",
              pageprops: { wikibase_item: "Q1575272" },
              pageimage: "Lead image.png",
            },
          ],
        },
      });
    if (host === "www.wikidata.org")
      return json({
        entities: {
          Q1575272: {
            labels: { ko: { language: "ko", value: "은대구" } },
            claims: {
              P225: [claim(taxon)],
              P105: [claim({ id: rank })],
              P18: [claim("Species image.png")],
            },
          },
        },
      });
    if (host === "commons.wikimedia.org")
      return json(
        error
          ? { error: { code: error } }
          : {
              query: {
                pages: pages || [
                  image("Lead image.png", metadata),
                  image("Species image.png", metadata),
                ],
              },
            },
      );
    throw Error("unexpected_provider");
  };
}

test("exact taxon adds a separate Korean name and prefers its licensed P18 image over page-image order", async () => {
  const out = await lookupWikimediaSpecies(
    "Anoplopoma fimbria",
    createLookup(fixture(), { spacingMs: 0 }),
    signal(),
  );
  assert.equal(out.data.korean_name.name, "은대구");
  assert.equal(
    out.data.korean_name.matched_scientific_name,
    "Anoplopoma fimbria",
  );
  assert.equal(
    out.data.korean_name.source_url,
    "https://www.wikidata.org/wiki/Q1575272",
  );
  assert.equal(out.data.photo.selected_file, "Species image.png");
  assert.match(out.data.photo.selection_basis, /P18/);
  assert.equal(out.data.photo.author, "Photo Author");
  assert.equal(out.data.photo.credit, "Source Institute");
  assert.equal(out.data.photo.license, "CC BY-SA 4.0");
  assert.equal(
    out.data.photo.license_url,
    "https://creativecommons.org/licenses/by-sa/4.0",
  );
  assert.equal(out.lookups.length, 3);
});

test("a redirected page is not proof of species identity and cached entity matches are checked for each name", async () => {
  const lookup = createLookup(fixture(), { spacingMs: 0 });
  assert.ok(
    (await lookupWikimediaSpecies("Anoplopoma fimbria", lookup, signal())).data
      .photo,
  );
  const out = await lookupWikimediaSpecies("Anoplopoma", lookup, signal());
  assert.equal(out.data.photo, undefined);
  assert.equal(out.data.korean_name, undefined);
  assert.equal(out.data.wikimedia.status, "ambiguous");
  assert.equal(out.lookups.length, 2);
});

test("a non-species rank does not produce a Korean species name", async () => {
  const out = await lookupWikimediaSpecies(
    "Anoplopoma fimbria",
    createLookup(fixture({ rank: "Q34740" }), { spacingMs: 0 }),
    signal(),
  );
  assert.equal(out.data.photo, undefined);
  assert.equal(out.data.korean_name, undefined);
  assert.equal(out.data.wikimedia.status, "ambiguous");
});

test("restricted or unattributed CC images are rejected but Korean name remains available", async () => {
  for (const metadata of [
    {
      LicenseUrl: { value: "https://creativecommons.org/licenses/by-nc/4.0" },
      LicenseShortName: { value: "CC BY-NC 4.0" },
    },
    { Artist: { value: "" } },
    {
      Artist: {
        value:
          "No machine-readable author provided. Bot assumed (based on copyright claims).",
      },
    },
    { Artist: { value: "Unknown author" } },
    {
      LicenseUrl: { value: "" },
      Copyrighted: { value: "False" },
      LicenseShortName: { value: "unknown" },
    },
  ]) {
    const out = await lookupWikimediaSpecies(
      "Anoplopoma fimbria",
      createLookup(fixture({ metadata }), { spacingMs: 0 }),
      signal(),
    );
    assert.equal(out.data.photo, undefined);
    assert.equal(out.data.korean_name.name, "은대구");
    assert.equal(out.lookups.at(-1).status, "notfound");
  }
});

test("explicit public-domain metadata retains the file's rights statement as its source", async () => {
  const out = await lookupWikimediaSpecies(
    "Anoplopoma fimbria",
    createLookup(
      fixture({
        metadata: {
          Artist: {
            value:
              'Unknown author<span style="display: none;">Unknown author</span>',
          },
          LicenseUrl: { value: "" },
          LicenseShortName: { value: "Public domain" },
          Copyrighted: { value: "False" },
        },
      }),
      { spacingMs: 0 },
    ),
    signal(),
  );
  assert.equal(out.data.photo.license, "Public domain");
  assert.equal(out.data.photo.license_url, out.data.photo.page);
  assert.equal(out.data.photo.author, "Unknown author");
});

test("an unavailable P18 photo falls back to the same species' licensed Wikipedia image", async () => {
  const out = await lookupWikimediaSpecies(
    "Anoplopoma fimbria",
    createLookup(fixture({ pages: [image("Lead image.png")] }), {
      spacingMs: 0,
    }),
    signal(),
  );
  assert.equal(out.data.photo.selected_file, "Lead image.png");
  assert.match(out.data.photo.selection_basis, /Wikipedia/);
});

test("MediaWiki provider errors remain errors, not missing photos", async () => {
  const out = await lookupWikimediaSpecies(
    "Anoplopoma fimbria",
    createLookup(fixture({ error: "maxlag" }), { spacingMs: 0 }),
    signal(),
  );
  assert.equal(out.lookups.at(-1).status, "error");
  assert.equal(out.lookups.at(-1).error_kind, "provider");
  assert.equal(out.lookups.at(-1).provider_code, "maxlag");
  assert.equal(out.data.photo, undefined);
});

test("GBIF fallback ranks whole-fish metadata above a person holding it, preserving the paper name", async () => {
  const organism = {
      scientific_name: "Test species",
      common_name: "논문 원문명",
    },
    before = structuredClone(organism);
  const result = await createEnricher(
    async (url) => {
      if (url.includes("marinespecies")) return json([]);
      if (url.includes("wikipedia"))
        return json({ query: { pages: [{ missing: true }] } });
      if (url.includes("/v2/species/match"))
        return json({
          usage: { key: 123, canonicalName: "Test species", rank: "SPECIES" },
          diagnostics: { matchType: "EXACT", confidence: 100 },
        });
      if (url.includes("mediaType="))
        return json({
          results: [
            {
              key: 1,
              speciesKey: 123,
              media: [
                {
                  type: "StillImage",
                  identifier: "https://example.org/person.jpg",
                  title: "Angler holding fish",
                  license: "https://creativecommons.org/licenses/by/4.0/",
                  creator: "A",
                },
              ],
            },
            {
              key: 2,
              speciesKey: 123,
              media: [
                {
                  type: "StillImage",
                  identifier: "https://example.org/fish.jpg",
                  title: "Photograph of whole fish lateral view",
                  license: "https://creativecommons.org/licenses/by/4.0/",
                  creator: "B",
                },
              ],
            },
          ],
        });
      if (url.includes("/occurrence/search")) return json({ count: 0 });
      throw Error("unexpected_provider");
    },
    { spacingMs: 0 },
  )({ organisms: [organism] }, signal());
  assert.deepEqual(organism, before);
  assert.equal(
    result.species["test species"].photo.url,
    "https://example.org/fish.jpg",
  );
  assert.equal(result.species["test species"].photo.author, "B");
  assert.match(result.species["test species"].photo.selection_basis, /GBIF/);
});

test("a Korean label is not translated or invented when the exact species only has another language", async () => {
  const base = fixture();
  const lookup = createLookup(
    async (url) => {
      const response = await base(url);
      if (!url.includes("wikidata.org")) return response;
      const payload = await response.json();
      payload.entities.Q1575272.labels = {
        en: { language: "en", value: "sablefish" },
      };
      return json(payload);
    },
    { spacingMs: 0 },
  );
  const result = await lookupWikimediaSpecies(
    "Anoplopoma fimbria",
    lookup,
    signal(),
  );
  assert.equal(result.data.korean_name, undefined);
  assert.ok(result.data.photo);
});

const oysterTaxonomy = () => ({
  reported_name: "Crassostrea gigas",
  accepted_name: "Magallana gigas",
  accepted_aphia_id: 836033,
  evidence: {
    provider: "WoRMS",
    query: "Crassostrea gigas",
    status: "ok",
    source_url:
      "https://www.marinespecies.org/rest/AphiaRecordsByName/Crassostrea%20gigas?like=false&marine_only=false",
    fetched_at: "2026-12-28T00:00:00Z",
    raw: {
      AphiaID: 140656,
      scientificname: "Crassostrea gigas",
      valid_AphiaID: 836033,
      valid_name: "Magallana gigas",
      status: "superseded combination",
    },
  },
});

test("a Wikidata former name requires the current exact WoRMS accepted-name relation", async () => {
  const taxonomy = oysterTaxonomy(),
    before = structuredClone(taxonomy);
  const lookup = createLookup(fixture({ taxon: "Crassostrea gigas" }), {
    spacingMs: 0,
  });
  const out = await lookupWikimediaSpecies(
    "Magallana gigas",
    lookup,
    signal(),
    { taxonomy },
  );
  assert.equal(out.data.wikimedia.status, "ok");
  assert.equal(out.data.photo.matched_scientific_name, "Crassostrea gigas");
  assert.equal(out.data.photo.accepted_scientific_name, "Magallana gigas");
  assert.equal(out.data.photo.taxonomic_evidence.accepted_aphia_id, 836033);
  assert.equal(
    out.data.korean_name.taxonomic_evidence.source_url,
    taxonomy.evidence.source_url,
  );
  assert.match(out.data.photo.selection_basis, /WoRMS/);
  assert.deepEqual(taxonomy, before);
  // Entity/사진의 캐시가 있어도 증거 없는 같은 조회는 구학명 일치로 재사용하지 않습니다.
  const unproven = await lookupWikimediaSpecies(
    "Magallana gigas",
    lookup,
    signal(),
  );
  assert.equal(unproven.data.wikimedia.status, "ambiguous");
  assert.equal(unproven.data.photo, undefined);
});

test("failed, mismatched, or different AphiaID evidence cannot authorize a Wikidata synonym", async () => {
  for (const mutate of [
    (x) => {
      x.accepted_aphia_id = 999;
    },
    (x) => {
      x.evidence.status = "error";
    },
    (x) => {
      x.evidence.query = "Unrelated species";
    },
    (x) => {
      x.evidence.raw.scientificname = "Unrelated species";
    },
    (x) => {
      x.evidence.raw.valid_name = "Unrelated species";
    },
    (x) => {
      x.evidence.source_url = "https://example.org/unverified";
    },
  ]) {
    const taxonomy = oysterTaxonomy();
    mutate(taxonomy);
    const out = await lookupWikimediaSpecies(
      "Magallana gigas",
      createLookup(fixture({ taxon: "Crassostrea gigas" }), { spacingMs: 0 }),
      signal(),
      { taxonomy },
    );
    assert.equal(out.data.wikimedia.status, "ambiguous");
    assert.equal(out.data.photo, undefined);
    assert.equal(out.data.korean_name, undefined);
  }
  const nonSpecies = await lookupWikimediaSpecies(
    "Magallana gigas",
    createLookup(fixture({ taxon: "Crassostrea gigas", rank: "Q34740" }), {
      spacingMs: 0,
    }),
    signal(),
    { taxonomy: oysterTaxonomy() },
  );
  assert.equal(nonSpecies.data.wikimedia.status, "ambiguous");
});

test("species enrichment passes only successful WoRMS evidence and opts into bounded retry", async () => {
  const taxonomy = oysterTaxonomy(),
    options = [],
    base = fixture({ taxon: "Crassostrea gigas" });
  const realLookup = createLookup(
    async (url) => {
      if (url.includes("marinespecies")) return json([taxonomy.evidence.raw]);
      if (url.includes("/v2/species/match"))
        return json({
          usage: {
            key: 1,
            canonicalName: "Crassostrea gigas",
            rank: "SPECIES",
          },
          acceptedUsage: {
            key: 2,
            canonicalName: "Magallana gigas",
            rank: "SPECIES",
          },
          diagnostics: { matchType: "EXACT", confidence: 100 },
        });
      if (url.includes("api.obis.org")) return json({ records: 1 });
      if (url.includes("/occurrence/search")) return json({ count: 1 });
      return base(url);
    },
    { spacingMs: 0 },
  );
  const lookup = async (input, signal) => {
    options.push(input);
    return realLookup(input, signal);
  };
  const out = await lookupSpecies("Crassostrea gigas", lookup, {}, signal());
  assert.equal(out.data.scientific_name_reported, "Crassostrea gigas");
  assert.equal(out.data.accepted_scientific_name, "Magallana gigas");
  assert.equal(out.data.wikimedia.status, "ok");
  assert.equal(out.data.photo.taxonomic_evidence.accepted_aphia_id, 836033);
  const worms = options.find((x) => x.provider === "WoRMS");
  assert.equal(worms.timeoutMs, 20_000);
  assert.equal(worms.retries, 1);
});

test("known CC 2.5 and Japan 2.1 deed URLs preserve attribution while NC and missing authors stay rejected", async () => {
  for (const licenseURL of [
    "https://creativecommons.org/licenses/by-sa/2.1/jp/deed.en",
    "https://creativecommons.org/licenses/by-sa/2.5",
    "https://creativecommons.org/licenses/by/4.0/deed.ko",
  ]) {
    const out = await lookupWikimediaSpecies(
      "Sebastes schlegelii",
      createLookup(
        fixture({
          taxon: "Sebastes schlegelii",
          metadata: {
            LicenseUrl: { value: licenseURL },
            Artist: { value: "Tomarin" },
          },
        }),
        { spacingMs: 0 },
      ),
      signal(),
    );
    assert.equal(out.data.photo.author, "Tomarin");
    assert.equal(out.data.photo.license_url, licenseURL);
    assert.equal(out.data.photo.title, "Species image.png");
    assert.match(out.data.photo.note, /원본 제목: Species image\.png/);
  }
  for (const metadata of [
    {
      LicenseUrl: { value: "https://creativecommons.org/licenses/by-sa/2.5" },
      Artist: { value: "" },
    },
    {
      LicenseUrl: {
        value: "https://creativecommons.org/licenses/by-nc/2.1/jp/deed.en",
      },
    },
    { LicenseUrl: { value: "https://creativecommons.org/licenses/by-sa/9.0" } },
  ]) {
    const out = await lookupWikimediaSpecies(
      "Sebastes schlegelii",
      createLookup(fixture({ taxon: "Sebastes schlegelii", metadata }), {
        spacingMs: 0,
      }),
      signal(),
    );
    assert.equal(out.data.photo, undefined);
    assert.equal(out.lookups.at(-1).status, "notfound");
  }
});
