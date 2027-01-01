import {
  endpoint,
  list,
  nameKey,
  statusRecord,
  textValue,
  today,
} from "./external-http.mjs";
import { lookupKosis } from "./providers-domestic.mjs";
import { lookupWikimediaSpecies } from "./providers-wikimedia.mjs";
import { photoKind } from "./photo-policy.mjs";

/** 명명자 표기는 조회어에서만 분리합니다. 약칭·불명확한 종을 완전한 학명으로 추측하지 않습니다. */
export function parseSpeciesName(value) {
  const reported = typeof value === "string" ? value.trim() : "";
  if (!reported || reported.length > 150 || /^(NR|NA)$/i.test(reported))
    return null;
  const normalized = reported.replace(/\s+/g, " ");
  const match = normalized.match(
    /^([A-Z][a-z-]+ [a-z][a-z-]+(?: [a-z][a-z-]+)?) (\(?[A-Z][A-Za-z .&'’-]*(?:,?\s*[12]\d{3}[a-z]?)?\)?)$/,
  );
  if (match) {
    const authority = match[2].trim();
    if (authority.startsWith("(") !== authority.endsWith(")")) return null;
    return { reported, query: match[1], authority };
  }
  // 명명자가 없는 기존 입력은 그대로 조회하되 숫자·쉼표·괄호를 무조건 제거하지 않습니다.
  return /^[A-Za-z][A-Za-z .()'-]{2,149}$/.test(normalized)
    ? { reported, query: reported, authority: "" }
    : null;
}

// 기본 비교에서는 괄호·쉼표·공백 차이만 허용합니다.
const authorityKey = (value) => nameKey(value).replace(/[(),\s]/g, "");

function authorityMatchBasis(reported, actual, soleExactCandidate) {
  if (!reported || !actual) return "";
  if (authorityKey(reported) === authorityKey(actual))
    return "exact authority; punctuation and whitespace normalized";
  if (!soleExactCandidate) return "";
  const unwrapped = (value) =>
    String(value)
      .trim()
      .replace(/^\((.*)\)$/, "$1");
  // 원문이 단일 성·연도만 적고 DB가 앞에 점이 붙은 이니셜만 추가한 경우에 한정합니다.
  // 원문에도 이니셜이 있거나 저자가 여럿이면 이를 제거해서 맞추지 않습니다.
  const source = unwrapped(reported).match(
    /^([A-Z][A-Za-z'’-]+),?\s*([12]\d{3}[a-z]?)$/,
  );
  const provider = unwrapped(actual).match(
    /^(?:[A-Z]\.\s*){1,4}([A-Z][A-Za-z'’-]+),?\s*([12]\d{3}[a-z]?)$/,
  );
  return source &&
    provider &&
    nameKey(source[1]) === nameKey(provider[1]) &&
    source[2] === provider[2]
    ? "reported initials omitted; same surname and year"
    : "";
}

function checkGbif(payload, key, worms, reportedAuthority) {
  const usage = payload?.usage,
    diagnostics = payload?.diagnostics,
    accepted = payload?.acceptedUsage || usage;
  if (!usage?.key || diagnostics?.matchType === "NONE")
    return { status: "notfound" };
  const exact =
    nameKey(usage.canonicalName) === key && diagnostics?.matchType === "EXACT";
  const exactAlternatives = list(diagnostics?.alternatives).filter(
    (row) =>
      nameKey(row.usage?.canonicalName) === key &&
      row.diagnostics?.matchType === "EXACT" &&
      (row.acceptedUsage || row.usage)?.key !== accepted.key,
  );
  const alternatives = exactAlternatives.filter(
    (row) =>
      Number(row.diagnostics?.confidence) >= Number(diagnostics.confidence),
  );
  const authorityVerified =
    worms?.authority &&
    nameKey(usage.authorship) === nameKey(worms.authority) &&
    !alternatives.some(
      (row) => nameKey(row.usage?.authorship) === nameKey(worms.authority),
    );
  const authorityBasis = reportedAuthority
    ? authorityMatchBasis(
        reportedAuthority,
        usage.authorship,
        exact && !exactAlternatives.length,
      )
    : "";
  const authorityConflict = reportedAuthority && !authorityBasis;
  const conflict =
    worms?.valid_name &&
    nameKey(accepted.canonicalName) !== nameKey(worms.valid_name);
  if (
    !exact ||
    conflict ||
    authorityConflict ||
    (alternatives.length && (reportedAuthority || !authorityVerified))
  )
    return {
      status: "ambiguous",
      reason: authorityConflict
        ? "논문에 보고된 명명자·연도와 GBIF의 명명자가 일치하지 않습니다."
        : conflict
          ? "WoRMS와 GBIF의 유효 학명이 일치하지 않습니다."
          : "정확한 학명 일치 또는 동명이종 구분을 확인하지 못했습니다.",
      ...(authorityConflict
        ? { reason_code: "reported_authority_unverified" }
        : {}),
      candidates: [usage, ...alternatives.map((row) => row.usage)]
        .slice(0, 10)
        .map((row) => ({
          id: row.key,
          name: row.canonicalName,
          authority: row.authorship,
        })),
    };
  return {
    status: "ok",
    taxon_key: accepted.key,
    scientific_name: usage.canonicalName,
    accepted_scientific_name: accepted.canonicalName,
    authority: usage.authorship || "",
    ...(reportedAuthority ? { authority_match_basis: authorityBasis } : {}),
    rank: usage.rank,
    match_type: "EXACT",
    confidence: diagnostics.confidence,
    crosscheck: worms
      ? "WoRMS accepted name agrees"
      : "WoRMS unavailable; exact GBIF match",
    url: `https://www.gbif.org/species/${encodeURIComponent(accepted.key)}`,
  };
}

export async function lookupSpecies(name, lookup, env, signal) {
  const parsed = parseSpeciesName(name);
  if (!parsed) {
    const skipped = statusRecord(
      "WoRMS",
      name,
      "skipped",
      "조회 가능한 학명이 없습니다.",
    );
    return {
      data: { status: "skipped", scientific_name_reported: name },
      lookups: [skipped],
    };
  }
  const queryName = parsed.query,
    reportedAuthority = parsed.authority,
    key = nameKey(queryName),
    lookups = [];
  const wormsResponse = await lookup(
    {
      provider: "WoRMS",
      query: queryName,
      // 간헐적인 지연만 같은 학명으로 한 번 재시도하고 다른 종으로 대체하지 않습니다.
      timeoutMs: 20_000,
      retries: 1,
      url: endpoint(
        `https://www.marinespecies.org/rest/AphiaRecordsByName/${encodeURIComponent(queryName)}`,
        { like: false, marine_only: false },
      ),
      transform(payload) {
        const matches = list(payload).filter(
          (row) =>
            nameKey(row.scientificname) === key &&
            row.valid_name &&
            row.valid_AphiaID,
        );
        if (!matches.length) return { status: "notfound" };
        if (matches.length !== 1)
          return {
            status: "ambiguous",
            candidates: matches.slice(0, 20).map((row) => ({
              id: row.AphiaID,
              name: row.scientificname,
              authority: row.authority,
            })),
          };
        const fields = [
          "AphiaID",
          "valid_AphiaID",
          "scientificname",
          "valid_name",
          "authority",
          "valid_authority",
          "status",
          "kingdom",
          "phylum",
          "class",
          "order",
          "family",
          "genus",
          "isMarine",
          "isBrackish",
          "isFreshwater",
          "isTerrestrial",
        ];
        return {
          status: "ok",
          raw: Object.fromEntries(
            fields.map((field) => [field, matches[0][field] ?? null]),
          ),
        };
      },
    },
    signal,
  );
  // 캐시에는 학명별 응답만 들어갑니다. 같은 URL의 다른 명명자 요청은 매번 다시 검증합니다.
  const provenance = {
    scientific_name_reported: name,
    scientific_name_query: queryName,
    reported_authority: reportedAuthority,
  };
  const worms = { ...wormsResponse, ...provenance };
  const wormsAuthorityBasis =
    reportedAuthority && worms.status === "ok"
      ? authorityMatchBasis(reportedAuthority, worms.raw?.authority, true)
      : "";
  if (wormsAuthorityBasis) worms.authority_match_basis = wormsAuthorityBasis;
  if (reportedAuthority && worms.status === "ok" && !wormsAuthorityBasis) {
    worms.status = "ambiguous";
    worms.reason =
      "논문에 보고된 명명자·연도와 WoRMS의 명명자가 일치하지 않습니다.";
    worms.reason_code = "reported_authority_unverified";
    worms.candidates = [
      {
        id: worms.raw?.AphiaID,
        name: worms.raw?.scientificname,
        authority: worms.raw?.authority,
      },
    ];
  }
  lookups.push(worms);
  const w = worms.status === "ok" ? worms.raw : undefined;
  const data = {
    status: worms.status,
    ...provenance,
    accepted_scientific_name: w?.valid_name || "",
    taxonomic_match_status: w?.status || worms.status,
    taxonomic_match_type: reportedAuthority
      ? "exact scientific name and reported authority"
      : "exact scientific name",
    sources: [worms.source_url],
    fetched: today(),
    unavailable: ["photos"],
  };
  if (worms.status === "ok")
    data.worms = {
      aphia_id: w.valid_AphiaID,
      matched_aphia_id: w.AphiaID,
      url: `https://www.marinespecies.org/aphia.php?p=taxdetails&id=${w.valid_AphiaID}`,
      authority: w.valid_authority || "",
      habitat: [
        ["isMarine", "marine"],
        ["isBrackish", "brackish"],
        ["isFreshwater", "freshwater"],
        ["isTerrestrial", "terrestrial"],
      ]
        .filter(([field]) => w[field] === 1)
        .map(([, label]) => label),
      taxonomy: Object.fromEntries(
        ["kingdom", "phylum", "class", "order", "family", "genus"].map(
          (field) => [field, w[field] || ""],
        ),
      ),
    };
  // WoRMS의 저자명을 동명이종 구별에 사용하되 두 DB의 유효 학명도 교차 확인합니다.
  const gbifResponse = await lookup(
    {
      provider: "GBIF",
      query: queryName,
      url: endpoint("https://api.gbif.org/v2/species/match", {
        scientificName: reportedAuthority
          ? `${queryName} ${reportedAuthority}`
          : w?.authority
            ? `${queryName} ${w.authority}`
            : queryName,
        strict: true,
        verbose: true,
      }),
      // 문헌의 명명자와 WoRMS 대조는 캐시를 읽은 뒤 수행합니다.
      transform(payload) {
        return { status: "ok", raw: payload };
      },
    },
    signal,
  );
  const { raw: gbifPayload, ...gbifMetadata } = gbifResponse;
  const gbif = {
    ...gbifMetadata,
    ...provenance,
    ...(gbifResponse.status === "ok"
      ? checkGbif(gbifPayload, key, w, reportedAuthority)
      : {}),
  };
  lookups.push(gbif);
  data.gbif = gbif;
  data.sources.push(gbif.source_url);
  const authorityAllowed =
    !reportedAuthority ||
    (worms.status !== "ambiguous" &&
      gbif.status !== "ambiguous" &&
      (worms.status === "ok" || gbif.status === "ok"));
  if (reportedAuthority) {
    data.authority_match_status = authorityAllowed ? "matched" : "unverified";
    if (authorityAllowed)
      data.authority_match_evidence = [worms, gbif]
        .filter(
          (record) => record.status === "ok" && record.authority_match_basis,
        )
        .map((record) => ({
          provider: record.provider,
          match_basis: record.authority_match_basis,
        }));
    if (!authorityAllowed) {
      data.status =
        worms.status === "ambiguous" || gbif.status === "ambiguous"
          ? "ambiguous"
          : worms.status;
      data.accepted_scientific_name = "";
      data.taxonomic_match_status = "reported authority unverified";
      delete data.worms;
    }
  }
  // 두 분류 DB 중 하나에서 정확히 확인한 유효 학명만 대표 종 자료에 사용합니다.
  if (authorityAllowed && (worms.status === "ok" || gbif.status === "ok")) {
    const wikimedia = await lookupWikimediaSpecies(
      w?.valid_name || gbif.accepted_scientific_name || name,
      lookup,
      signal,
      worms.status === "ok"
        ? {
            taxonomy: {
              reported_name: queryName,
              accepted_name: w.valid_name,
              accepted_aphia_id: w.valid_AphiaID,
              evidence: worms,
            },
          }
        : {},
    );
    Object.assign(data, wikimedia.data);
    lookups.push(...wikimedia.lookups);
    data.sources.push(
      ...wikimedia.lookups.map((row) => row.source_url).filter(Boolean),
    );
    if (data.photo)
      data.unavailable = data.unavailable.filter((item) => item !== "photos");
  }
  if (authorityAllowed && gbif.status === "ok") {
    if (worms.status !== "ok") {
      data.status = "ok";
      data.accepted_scientific_name = gbif.accepted_scientific_name;
      data.taxonomic_match_status = "GBIF exact match";
    }
    const occurrence = await lookup(
      {
        provider: "GBIF occurrences",
        query: name,
        url: endpoint("https://api.gbif.org/v1/occurrence/search", {
          taxonKey: gbif.taxon_key,
          limit: 0,
        }),
        transform(payload) {
          if (!Number.isSafeInteger(payload?.count) || payload.count < 0)
            throw new Error("invalid_count");
          return {
            status: "ok",
            records: payload.count,
            scope: "global published occurrence records",
            note: "분포 관측자료의 건수이며 개체수·생산량·실험 표본수가 아닙니다.",
          };
        },
      },
      signal,
    );
    lookups.push(occurrence);
    data.gbif.occurrence = occurrence;
    if (!data.photo) {
      const photo = await lookup(
        {
          provider: "GBIF photo",
          query: name,
          url: endpoint("https://api.gbif.org/v1/occurrence/search", {
            taxonKey: gbif.taxon_key,
            mediaType: "StillImage",
            license: "CC_BY_4_0",
            limit: 10,
          }),
          transform(payload) {
            if (!Array.isArray(payload?.results))
              throw new Error("invalid_gbif_media_response");
            const candidates = [];
            for (const record of payload.results) {
              // 상위 분류·근연종 사진과 출처 불명 라이선스 사진을 채택하지 않습니다.
              if (String(record.speciesKey) !== String(gbif.taxon_key))
                continue;
              for (const media of list(record.media)) {
                if (
                  media.type !== "StillImage" ||
                  !/^https:\/\//.test(media.identifier || "")
                )
                  continue;
                const license = String(media.license || "");
                if (
                  !/^https?:\/\/creativecommons\.org\/(licenses\/by\/4\.0|publicdomain\/zero\/1\.0)\//.test(
                    license,
                  )
                )
                  continue;
                const author = textValue(
                  media.creator || media.rightsHolder,
                  200,
                );
                if (!license.includes("/zero/") && !author) continue;
                const description = textValue(
                  media.title || media.description || record.occurrenceRemarks,
                  800,
                );
                const quality =
                  (/lateral|side view|full.body|whole fish|portrait/i.test(
                    description,
                  )
                    ? 10
                    : 0) -
                  (/holding|held by|fisherman|angler|person|people|dissect|histolog|otolith|x-ray/i.test(
                    description,
                  )
                    ? 20
                    : 0);
                const kind = photoKind({ title: media.title, description });
                if (kind.image_kind !== "photograph" || quality < 0) continue;
                candidates.push({
                  quality,
                  photo: {
                    ...kind,
                    matched_scientific_name: gbif.scientific_name,
                    accepted_scientific_name: gbif.accepted_scientific_name,
                    url: media.identifier,
                    author,
                    license: license.includes("/zero/")
                      ? "CC0 1.0"
                      : "CC BY 4.0",
                    license_url: license,
                    source:
                      "GBIF · " +
                      textValue(
                        media.publisher ||
                          record.datasetName ||
                          "public occurrence",
                        150,
                      ),
                    page: `https://www.gbif.org/occurrence/${record.key}`,
                    note: "동일 종으로 등록된 공개 관측 사진입니다. 논문의 시험 개체 사진이 아닙니다.",
                    occurrence_key: record.key,
                    description,
                    selection_basis:
                      "GBIF 관측 사진 대체 · 동일 speciesKey · 사진별 공개 이용조건 · 메타데이터 선별",
                  },
                });
              }
            }
            candidates.sort((a, b) => b.quality - a.quality);
            if (candidates.length)
              return { status: "ok", photo: candidates[0].photo };
            return {
              status: "notfound",
              reason:
                "조회한 10건에서 정확한 종 식별자와 사진별 CC BY/CC0 이용조건을 함께 확인하지 못했습니다.",
            };
          },
        },
        signal,
      );
      lookups.push(photo);
      data.photo_lookup = photo;
      if (photo.photo) {
        data.photo = photo.photo;
        data.unavailable = data.unavailable.filter((item) => item !== "photos");
      }
    }
  }
  if (authorityAllowed && worms.status === "ok") {
    const obis = await lookup(
      {
        provider: "OBIS",
        query: name,
        url: endpoint("https://api.obis.org/v3/statistics", {
          taxonid: w.valid_AphiaID,
        }),
        transform(payload) {
          if (!Number.isSafeInteger(payload?.records) || payload.records < 0)
            throw new Error("invalid_count");
          return {
            status: "ok",
            records: payload.records,
            datasets: payload.datasets ?? null,
            year_range: list(payload.yearrange).slice(0, 2),
            aphia_id: w.valid_AphiaID,
            scope: "global OBIS occurrence records",
            note: "관측자료의 건수이며 개체수·생산량·위험도가 아닙니다. 0건은 생물의 부재를 뜻하지 않습니다.",
          };
        },
      },
      signal,
    );
    lookups.push(obis);
    data.obis = obis;
    data.sources.push(obis.source_url);
  } else {
    data.obis = statusRecord(
      "OBIS",
      name,
      "skipped",
      "일치하는 WoRMS AphiaID가 없어 자동 종 연결을 건너뛰었습니다.",
    );
    lookups.push(data.obis);
  }
  data.kosis = authorityAllowed
    ? await lookupKosis(queryName, lookup, env, signal)
    : statusRecord(
        "KOSIS",
        name,
        "skipped",
        "보고된 명명자를 확인하지 못해 종 통계 연결을 건너뛰었습니다.",
        provenance,
      );
  lookups.push(data.kosis);
  return { data, lookups };
}
