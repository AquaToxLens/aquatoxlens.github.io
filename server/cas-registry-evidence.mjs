import { today } from "./external-http.mjs";

/** 형식 검사는 물질 식별의 증명이 아닙니다. 원문 CAS를 외부 값으로 덮어쓰지 않습니다. */
export function validCas(value) {
  if (typeof value !== "string" || !/^\d{2,7}-\d{2}-\d$/.test(value))
    return false;
  const digits = value.replaceAll("-", "");
  let sum = 0;
  for (let i = 0; i < digits.length - 1; i++)
    sum += (digits.length - 1 - i) * Number(digits[i]);
  return sum % 10 === Number(digits.at(-1));
}

const SOURCE = "CAS Common Chemistry";
const officialURL = (cas) =>
  `https://commonchemistry.cas.org/detail?cas_rn=${cas}`;
const reasons = {
  missing_record: "PubChem CAS 원출처 자료를 찾지 못했습니다.",
  record_mismatch:
    "CAS 원출처 응답의 RecordType 또는 CID가 요청한 화합물과 일치하지 않습니다.",
  invalid_record:
    "CAS 섹션 또는 원출처 참조의 응답 구조를 확인하지 못했습니다.",
  reference_mismatch:
    "CAS 정보의 ReferenceNumber를 유일한 원출처 참조와 연결하지 못했습니다.",
  no_registry_source:
    "CAS 섹션에서 CAS Common Chemistry의 정확한 원출처 참조를 찾지 못했습니다.",
  invalid_cas:
    "CAS 원출처 값 또는 SourceID의 CAS 형식·검사숫자가 유효하지 않습니다.",
  identifier_mismatch: "CAS 원출처의 Value와 SourceID가 같은 번호가 아닙니다.",
  invalid_registry_url:
    "CAS 원출처 링크가 해당 번호의 공식 HTTPS 상세 주소와 일치하지 않습니다.",
  registry_name_mismatch:
    "CAS 원출처 이름이 같은 CID의 정확한 동의어로 확인되지 않았습니다.",
  registry_candidate_mismatch:
    "CAS 원출처 번호가 보존된 PubChem 동의어 CAS 후보 목록에 포함되지 않습니다.",
  multiple_registry_cas:
    "CAS Common Chemistry 참조에서 서로 다른 CAS 번호가 확인되어 하나를 선택하지 않습니다.",
  unique_registry_candidate:
    "같은 CID의 정확한 동의어 이름과 CAS Common Chemistry의 번호·공식 링크가 일치하는 기존 후보 하나를 확인했습니다. 실제 시험 시약의 확정 CAS는 아니며 논문 미보고와 후속 규제 조회 보류를 유지합니다.",
};
const failed = (status, reason_code) => ({
  status,
  reason_code,
  reason: reasons[reason_code],
});

/** 이 단계는 CID별 원출처 구조만 해석합니다. 조회명·후보에 따른 판단을 캐시에 넣지 않습니다. */
function parseRegistry(payload, cid) {
  if (!payload) return failed("notfound", "missing_record");
  const record = payload.Record;
  if (record?.RecordType !== "CID" || record.RecordNumber !== cid)
    return failed("error", "record_mismatch");
  if (!Array.isArray(record.Reference) || !Array.isArray(record.Section))
    return failed("error", "invalid_record");
  const refs = new Map();
  for (const ref of record.Reference) {
    if (
      !ref ||
      !Number.isSafeInteger(ref.ReferenceNumber) ||
      ref.ReferenceNumber < 1
    )
      return failed("error", "invalid_record");
    if (refs.has(ref.ReferenceNumber))
      return failed("error", "reference_mismatch");
    refs.set(ref.ReferenceNumber, ref);
  }
  const entries = [];
  let fault;
  function walk(sections, depth = 0) {
    if (depth > 12 || !Array.isArray(sections)) {
      fault = "invalid_record";
      return;
    }
    for (const section of sections) {
      if (
        !section ||
        typeof section.TOCHeading !== "string" ||
        (section.Information != null && !Array.isArray(section.Information))
      ) {
        fault = "invalid_record";
        return;
      }
      if (section.TOCHeading === "CAS") {
        for (const info of section.Information || []) {
          if (
            !info ||
            !Number.isSafeInteger(info.ReferenceNumber) ||
            !refs.has(info.ReferenceNumber)
          ) {
            fault = "reference_mismatch";
            return;
          }
          const ref = refs.get(info.ReferenceNumber);
          if (ref.SourceName !== SOURCE) continue;
          const values = info.Value?.StringWithMarkup;
          if (
            !Array.isArray(values) ||
            !values.length ||
            values.some((x) => !x || typeof x.String !== "string") ||
            typeof ref.Name !== "string" ||
            !ref.Name ||
            typeof ref.SourceID !== "string" ||
            typeof ref.URL !== "string"
          ) {
            fault = "invalid_record";
            return;
          }
          entries.push({
            reference_number: ref.ReferenceNumber,
            source_id: ref.SourceID,
            name: ref.Name,
            source_url: ref.URL,
            information_url: info.URL ?? null,
            cas_values: values.map((x) => x.String),
            license_note:
              typeof ref.LicenseNote === "string" ? ref.LicenseNote : "",
            license_url:
              typeof ref.LicenseURL === "string" ? ref.LicenseURL : "",
          });
          // 임의 절단으로 복수 원출처 값을 유일한 값처럼 취급하지 않습니다.
          if (entries.length > 200) {
            fault = "invalid_record";
            return;
          }
        }
      }
      if (section.Section != null) walk(section.Section, depth + 1);
      if (fault) return;
    }
  }
  walk(record.Section);
  if (fault) return failed("error", fault);
  if (!entries.length) return failed("notfound", "no_registry_source");
  // 공통 캐시의 배열 길이 제한이 CAS 값의 유일성 판단을 바꾸지 않도록 내부 문자열로 보관합니다.
  return { status: "ok", _registry_entries: JSON.stringify(entries) };
}

/** 원출처 확인 후보만 반환하며 확정 CAS·규제 조회 여부는 변경하지 않습니다. */
export async function lookupCASRegistryEvidence(
  { cid, candidates, matchesName },
  lookup,
  signal,
) {
  const response = await lookup(
    {
      provider: "PubChem CAS registry evidence",
      query: String(cid),
      url: `https://pubchem.ncbi.nlm.nih.gov/rest/pug_view/data/compound/${cid}/JSON?heading=CAS`,
      transform: (payload) => parseRegistry(payload, cid),
    },
    signal,
  );
  const { _registry_entries, ...record } = response;
  const evidence = {
    ...record,
    source: SOURCE,
    cid,
    reason: record.reason || "",
    fetched: record.fetched || today(),
    references: [],
  };
  if (record.status !== "ok") return evidence;
  const entries = JSON.parse(_registry_entries);
  const candidateSet = new Set(candidates);
  let fault;
  const authorityCAS = new Set();
  for (const entry of entries) {
    const values = [...new Set(entry.cas_values)];
    const cas = entry.source_id;
    const exact_name_match = matchesName(entry.name) === true;
    const urlMatches =
      entry.source_url === officialURL(cas) &&
      (entry.information_url === null ||
        entry.information_url === officialURL(cas));
    const reason =
      !validCas(cas) || values.some((x) => !validCas(x))
        ? "invalid_cas"
        : values.length !== 1 || values[0] !== cas
          ? "identifier_mismatch"
          : !urlMatches
            ? "invalid_registry_url"
            : !exact_name_match
              ? "registry_name_mismatch"
              : !candidateSet.has(cas)
                ? "registry_candidate_mismatch"
                : "";
    // 외부에서 전달된 미확인 링크는 클릭 가능한 공식 출처로 제공하지 않습니다.
    evidence.references.push({
      cas: values[0] || "",
      name: entry.name,
      source_url: urlMatches ? entry.source_url : "",
      reference_number: entry.reference_number,
      source_id: cas,
      exact_name_match,
      license_note: entry.license_note,
      license_url: /^https:\/\//.test(entry.license_url)
        ? entry.license_url
        : "",
      ...(reason ? { reason_code: reason } : {}),
    });
    if (reason) fault ||= reason;
    else authorityCAS.add(cas);
  }
  if (fault) return { ...evidence, ...failed("ambiguous", fault) };
  if (authorityCAS.size !== 1)
    return { ...evidence, ...failed("ambiguous", "multiple_registry_cas") };
  return {
    ...evidence,
    status: "ok",
    preferred_cas: [...authorityCAS][0],
    reason_code: "unique_registry_candidate",
    reason: reasons.unique_registry_candidate,
  };
}
