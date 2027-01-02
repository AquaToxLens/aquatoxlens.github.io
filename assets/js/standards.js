/* 팀 재채점 기준 v1의 표시·환산 규칙. 원문 객체와 기존 판정은 변경하지 않습니다. */
(() => {
  "use strict";
  const VERSION = "2027-01-02.2";
  const PROTOCOL = "team-review-v1-2026-12-30";
  const text = (v) => (v == null ? "" : String(v).trim());
  const present = (v) =>
    !/^(?:|NR|NA|N\/A|미보고|미확인|해당 없음)$/i.test(text(v));
  const list = (v) => (Array.isArray(v) ? v : []);
  const flat = (v) => (Array.isArray(v) ? v.map(flat).join("; ") : text(v));
  // CAS 형식과 검증 숫자는 물질 동일성의 증거가 아닙니다. 투입 형태는 원문·원출처로 별도 확인합니다.
  function validCas(value) {
    const cas = text(value);
    if (!/^\d{2,7}-\d{2}-\d$/.test(cas)) return false;
    const digits = cas.replace(/-/g, "");
    let sum = 0;
    for (let i = 0; i < digits.length - 1; i++)
      sum += (digits.length - 1 - i) * Number(digits[i]);
    return sum % 10 === Number(digits.at(-1));
  }
  function auditCas(x = {}) {
    const reported = present(x.cas) ? text(x.cas) : null;
    const administeredForm = present(x.administered_form)
      ? text(x.administered_form)
      : null;
    const source = text(x.cas_source);
    // 세부분류(subtype)는 물질군 또는 여러 시험물질의 설명일 수 있어 실제 투입 형태로 대체하지 않습니다.
    return {
      reported,
      source: source || null,
      administered_form: administeredForm,
      format_valid: reported == null ? null : validCas(reported),
      status:
        reported == null
          ? "unreported_pending"
          : !validCas(reported)
            ? "invalid_number"
            : source !== "paper"
              ? "candidate_pending"
              : administeredForm
                ? "paper_reported_form_unverified"
                : "paper_reported_form_missing",
      verified: false,
      reason:
        reported == null
          ? "CAS 미보고는 번호가 없다는 확증이 아니므로 N/A로 채점하지 않습니다."
          : !validCas(reported)
            ? "CAS 형식 또는 검증 숫자가 맞지 않습니다."
            : source !== "paper"
              ? "논문 보고 번호가 아닌 후보이므로 투입 물질의 CAS로 확정하지 않습니다."
              : administeredForm
                ? "논문 보고 번호와 투입 형태를 보존했습니다. 실제 염·수화물·이성질체 등과 번호의 일치는 원문·원출처 대조가 필요합니다."
                : "논문 보고 번호의 실제 투입 형태가 명시되지 않아 일치 여부를 보류합니다.",
    };
  }
  const number = "[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?";
  const exponent = (v) =>
    text(v)
      .replace(
        /10([⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+)/g,
        (_, s) =>
          `1e${[...s].map((c) => ({ "⁻": "-", "⁺": "+" })[c] ?? "⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(c)).join("")}`,
      )
      .replace(
        /(?:([\d.]+)\s*[×x]\s*)?10\^([+-]?\d+)/gi,
        (_, a, b) => `${a || 1}e${b}`,
      )
      .replace(/μ|µ/g, "u")
      .replace(/−|⁻/g, "-")
      .replace(/¹/g, "1")
      .replace(
        /\b([numk]?g|[num]?mol)\s+(?:Cd\s+)?([m]?L|g|kg)\s*-1\b/gi,
        "$1/$2",
      );
  function significantDigits(value) {
    const mantissa = text(value).split(/[eE]/)[0].replace(/^[+-]/, "");
    const digits = mantissa.replace(".", "").replace(/^0+/, "");
    return Math.max(1, Math.min(3, digits.length || 1));
  }
  function formatNumber(value, source = "") {
    const digits = source ? significantDigits(source) : 3;
    return value === 0 ? "0" : String(Number(value.toPrecision(digits)));
  }
  // 매질·분모가 다른 값은 같은 단위처럼 합치거나 변환하지 않습니다.
  function unitRule(unit, kind) {
    const u = exponent(unit).toLowerCase().replace(/\s+/g, "");
    const massWater = { "g/l": 1e6, "mg/l": 1000, "ug/l": 1, "ng/l": 0.001 };
    if (
      u in massWater &&
      !["feed", "tissue", "sediment", "dose"].includes(kind)
    )
      return {
        unit: "µg/L",
        factor: massWater[u],
        dimension: "water_mass_concentration",
      };
    const massRatio = {
      "g/kg": 1000,
      "mg/kg": 1,
      "ug/g": 1,
      "mg/g": 1000,
      "ng/g": 0.001,
      "ug/kg": 0.001,
    };
    if (u in massRatio && ["feed", "tissue", "sediment"].includes(kind))
      return {
        unit:
          kind === "feed" ? "mg/kg feed" : kind === "tissue" ? "µg/g" : "mg/kg",
        factor: massRatio[u],
        dimension: kind,
      };
    if (/^mg\/kgbw(?:\/day)?$/.test(u))
      return {
        unit: u.endsWith("/day") ? "mg/kg bw/day" : "mg/kg bw",
        factor: 1,
        dimension: "body_weight_dose",
      };
    if (/^(?:particles?|microspheres?|beads?|items?)\/(?:l|ml|g)$/.test(u))
      return {
        unit: u.endsWith("/g") ? "particles/g" : "particles/L",
        factor: u.endsWith("/ml") ? 1000 : 1,
        dimension: "particle_number",
      };
    if (kind === "diameter" && ["nm", "um", "mm"].includes(u))
      return {
        unit: "µm",
        factor: { nm: 0.001, um: 1, mm: 1000 }[u],
        dimension: "diameter",
      };
    if (kind === "length" && ["mm", "cm", "m"].includes(u))
      return {
        unit: "cm",
        factor: { mm: 0.1, cm: 1, m: 100 }[u],
        dimension: "body_length",
      };
    if (kind === "weight" && ["mg", "g", "kg"].includes(u))
      return {
        unit: "g",
        factor: { mg: 0.001, g: 1, kg: 1000 }[u],
        dimension: "body_weight",
      };
    if (["time", "age", "recovery"].includes(kind)) {
      if (/^(?:hpf|hfp|dpf)$/.test(u))
        return {
          unit: "hpf",
          factor: u === "dpf" ? 24 : 1,
          dimension: "embryo_age",
        };
      const f = /^(?:min|mins|minute|minutes|분)$/.test(u)
        ? 1 / 60
        : /^(?:h|hr|hrs|hour|hours|시간)$/.test(u)
          ? 1
          : /^(?:d|day|days|일)$/.test(u)
            ? 24
            : /^(?:w|wk|wks|week|weeks|주)$/.test(u)
              ? 168
              : null;
      if (f != null) return { unit: "h", factor: f, dimension: kind };
    }
    if (kind === "temperature" && u === "°c")
      return { unit: "°C", factor: 1, dimension: "temperature" };
    if (kind === "response" && ["%", "fold", "foldchange"].includes(u))
      return {
        unit: u === "%" ? "%" : "fold",
        factor: 1,
        dimension: "response",
      };
    return null;
  }
  const units =
    "mg\\s*/\\s*kg\\s*bw(?:\\s*/\\s*day)?|[numk]?g\\s*/\\s*(?:kg|m?l|g)|(?:particles?|microspheres?|beads?|items?)\\s*/\\s*(?:ml|l|g)|hpf|hfp|dpf|minutes?|mins?|hours?|hrs?|days?|weeks?|wks?|nm|um|mm|cm|kg|mg|°C|fold(?: change)?|[%ghdmw]|시간|분|일|주";
  const quantityPattern = () =>
    new RegExp(
      `([<>=≤≥]?\\s*${number})(?:\\s*(±|\\+/-|–|—|to|-)\\s*(${number}))?\\s*(${units})(?![A-Za-z/])`,
      "gi",
    );
  // 숫자열의 마지막 값에만 단위가 붙었을 때 전체 목록을 보존합니다.
  // 숫자와 쉼표·and·및만 연속한 경우로 제한해 본문 숫자를 임의로 묶지 않습니다.
  const sharedUnitSeries = () =>
    new RegExp(`((?:${number}\\s*(?:,\\s*(?:and\\s*)?|;\\s*|\\band\\b\\s*|및\\s*))+)$`, "i");
  function quantities(raw, { kind = "concentration", field = "" } = {}) {
    const original = flat(raw);
    if (!present(original)) return [];
    if (/^(?:ND|N\.D\.|not detected|불검출)(?:\b|$)/i.test(original))
      return [
        {
          original,
          field,
          status: "not_detected",
          display: original,
          unit: null,
          values: null,
          reason: "불검출은 0으로 바꾸지 않습니다.",
        },
      ];
    let s = exponent(original);
    if (["time", "age", "recovery"].includes(kind))
      s = s
        .replace(
          /\bday\s+(\d+(?:\.\d+)?)\s+to\s+day\s+(\d+(?:\.\d+)?)/gi,
          "$1 to $2 days",
        )
        .replace(/\bdays?\s+(\d+(?:\.\d+)?)/gi, "$1 days");
    const result = [];
    for (const m of s.matchAll(quantityPattern())) {
      const before = s.slice(0, m.index),
        prefix = before.slice(-45),
        suffix = s.slice(m.index + m[0].length, m.index + m[0].length + 45);
      const localKind =
        kind === "concentration" &&
        /\b(?:dietary|feed|food)\b|사료|먹이/i.test(prefix + " " + suffix) &&
        /\/(?:g|kg)$/i.test(m[4].replace(/\s+/g, ""))
          ? "feed"
          : kind;
      const rule = unitRule(m[4], localKind);
      if (!rule) continue;
      const rawValue = m[1].trim().replace(/^[<>=≤≥]\s*/, "");
      // 공백 없는 쉼표는 천 단위와 목록을 구별할 수 없어 완료로 표시하지 않습니다.
      const compactComma = /\d,\s*$/.test(before) && !/^\s/.test(m[0]);
      const seriesPrefix = !compactComma && /^\s/.test(m[0])
        ? before.match(sharedUnitSeries())?.[1] || ""
        : "";
      const seriesSources = seriesPrefix
        ? [...seriesPrefix.matchAll(new RegExp(number, "g"))].map((v) => v[0])
        : [];
      const uncertainSeries = compactComma ||
        (seriesSources.length > 0 && (m[2] != null || /^[<>=≤≥]/.test(m[1].trim())));
      const rawSources = seriesSources.length && !uncertainSeries
        ? [...seriesSources, rawValue]
        : [rawValue, ...(m[3] == null ? [] : [m[3]])];
      const values = rawSources.map((v) => Number(v) * rule.factor);
      if (!values.every(Number.isFinite)) continue;
      // hpf/dpf는 연령입니다. 'from day'는 시작점일 수 있어 노출시간으로 확정하지 않습니다.
      const uncertainStart =
        kind === "time" &&
        /(?:from|starting|시작)\s*(?:day\s*)?$/i.test(prefix);
      const comparison =
        m[1].trim().match(/^[<>=≤≥]/)?.[0] ||
        (/up to\s*$|(?:by|until)\s*$|최대\s*$/i.test(prefix) ? "≤" : "");
      const basis =
        /^\s*(?:\(?\s*)?(dw|ww|dry weight|wet weight)\b/i.exec(suffix)?.[1] ||
        "";
      const roleMatches = [
        ...prefix.matchAll(/nominal|actual measured|measured|설정|실측/gi),
      ];
      const role = roleMatches.at(-1)?.[0] || "unspecified";
      const exactTime = ["time", "age", "recovery", "embryo_age"].includes(
        rule.dimension,
      );
      const display = seriesSources.length && !uncertainSeries
        ? `${values.map((v, i) => formatNumber(v, exactTime ? "" : rawSources[i])).join(", ")} ${rule.unit}${basis ? " " + basis : ""}`
        : `${comparison}${formatNumber(values[0], exactTime ? "" : rawValue)}${m[2] ? ` ${m[2] === "+/-" ? "±" : m[2]} ${formatNumber(values[1], exactTime ? "" : m[3])}` : ""} ${rule.unit}${basis ? " " + basis : ""}`;
      result.push({
        original,
        matched_text: seriesPrefix ? seriesPrefix + m[0] : m[0],
        field,
        status: uncertainStart || uncertainSeries ? "pending" : "converted",
        reason: uncertainSeries
          ? "쉼표로 이어진 숫자열의 구분 또는 한정어가 모호해 전체 수치를 환산하지 않았습니다."
          : uncertainStart
            ? "노출 개시 시점과 실제 노출기간을 구분해야 합니다."
            : seriesSources.length
              ? "명시된 동일 단위의 수치열 전체 환산"
              : "명시된 단위의 같은 차원 환산",
        dimension: rule.dimension,
        values: uncertainStart || uncertainSeries ? null : values,
        unit: rule.unit,
        comparison,
        shape: seriesSources.length && !uncertainSeries
          ? "series"
          : m[2]
            ? m[2] === "±" || m[2] === "+/-"
              ? "plus_minus"
              : "range"
            : "scalar",
        mass_basis:
          basis ||
          (["feed", "tissue", "sediment"].includes(localKind)
            ? "unknown"
            : "not_applicable"),
        concentration_role: role,
        factor: rule.factor,
        display: uncertainSeries ? "수치열 확인 필요" : uncertainStart ? "시점 역할 확인 필요" : display,
      });
    }
    return result.length
      ? result
      : [
          {
            original,
            field,
            status: "pending",
            display: "환산 보류",
            values: null,
            unit: null,
            reason:
              "표준단위·매질·분모 또는 숫자 표현을 확정할 수 없습니다. 원문을 유지합니다.",
          },
        ];
  }
  function particleSize(x) {
    const sources = [
      x.mp?.size_distribution,
      x.mp?.size_measured,
      x.particle_size,
      x.mp?.size_nominal,
    ].filter(present);
    for (const source of sources) {
      const q = quantities(source, { kind: "diameter" }).filter(
        (v) => v.status === "converted",
      );
      if (!q.length)
        return {
          value: null,
          status: "pending",
          original: source,
          reason:
            "보고된 입경·분포를 해석할 수 없어 명목 입경으로 대체하지 않습니다.",
        };
      const values = q.flatMap((v) => v.values);
      const lo = Math.min(...values),
        hi = Math.max(...values);
      if (
        q.some((v) => v.comparison || v.shape === "plus_minus") ||
        lo <= 0 ||
        (lo < 1 && hi >= 1) ||
        (lo < 5000 && hi >= 5000)
      )
        return {
          value: null,
          status: "pending",
          original: source,
          reason:
            "범위·오차·경계 사례는 평균만으로 크기군을 확정하지 않습니다.",
        };
      return {
        value: hi < 1 ? "나노" : hi < 5000 ? "미세" : "5 mm 이상",
        status: "derived",
        original: source,
        reason: "팀 v1: 1 µm 미만 나노, 1 µm 이상 5 mm 미만 미세",
        nominal_only: !present(x.mp?.size_distribution),
      };
    }
    return { value: null, status: "pending", reason: "입경 근거 미확인" };
  }
  function classify(x = {}) {
    const desc = [x.name, x.subtype, x.category_basis]
      .filter(present)
      .join(" ");
    const cat = text(x.category),
      sub = text(x.subcategory);
    const plastic =
      present(x.mp?.polymer_type) ||
      /plastic|poly(?:styrene|ethylene|propylene|vinyl|amide|ester|carbonate)|microfiber|플라스틱/i.test(
        desc + " " + sub,
      );
    let main = null,
      detail = null;
    if (/^PFAS$/i.test(cat)) [main, detail] = ["PFAS", sub || text(x.name)];
    else if (plastic)
      [main, detail] = [
        "플라스틱 입자",
        present(x.mp?.polymer_type)
          ? x.mp.polymer_type
          : text(x.subtype || x.name),
      ];
    else if (/^Nano|^Micro/.test(cat))
      [main, detail] = ["기타 입자", sub || text(x.name)];
    else if (cat === "Metals and metalloids")
      [main, detail] = ["금속·준금속", text(x.name)];
    else if (cat === "Agrochemicals")
      [main, detail] = [
        "농약 및 변환산물",
        /metaboli|transformation product|degradation product|변환산물|대사산물/i.test(
          desc,
        )
          ? "농약 유래 변환산물"
          : sub,
      ];
    else if (cat === "Pharmaceuticals") [main, detail] = ["의약물질", sub];
    else if (cat === "Biological toxins") [main, detail] = ["천연독소", sub];
    else if (
      [
        "Organic chemicals",
        "Inorganic chemicals",
        "Personal care products",
        "Plastic additives",
      ].includes(cat)
    )
      [main, detail] = ["산업·생활화학물질", sub];
    else if (/mixture|혼합물|environmental sample|환경시료/i.test(desc))
      [main, detail] = ["기타·혼합물", text(x.name)];
    return {
      toxicant_id: x.id,
      original_name: x.name,
      original_category: cat,
      original_subcategory: sub,
      main,
      detail,
      status: main ? "derived_from_extraction" : "pending",
      size: plastic || /^Nano|^Micro/.test(cat) ? particleSize(x) : null,
      weathering: present(x.mp?.weathering) ? x.mp.weathering : null,
      administered_form: present(x.administered_form)
        ? x.administered_form
        : null,
      cas_audit: auditCas(x),
      reason: main
        ? "원문명과 기존 영문 분류를 보존한 팀 분류 대응값. 원문 대조 필요."
        : "주분류의 근거가 부족하여 보류",
    };
  }
  function exposure(group = {}, data = {}) {
    const ids = [...new Set(list(group.toxicant_ids))],
      tox = ids
        .map((id) => list(data.toxicants).find((t) => t.id === id))
        .filter(Boolean),
      route = text(group.route);
    const routes = [
      ...new Set(
        [
          /waterborne|수중|immersion|culture solution/i.test(route)
            ? "수중"
            : "",
          /dietary|먹이|feed|oral/i.test(route) ? "먹이·경구" : "",
          /inject|주사/i.test(route) ? "주사" : "",
        ].filter(Boolean),
      ),
    ];
    const known = ids.length > 0 && tox.length === ids.length;
    const combination =
      known && ids.length === 1
        ? "single_substance"
        : known &&
            ids.length > 1 &&
            /^(yes|true)$/i.test(text(group.combined_exposure))
          ? "multiple_substances"
          : known && /^(no|false)$/i.test(text(group.combined_exposure))
            ? "separate_treatments"
            : "pending";
    const source = group.study_type_evidence || group.test_type_evidence;
    const type = group.test_type || group.study_type;
    // 논문 전체의 study_type(원저/리뷰)나 기간 숫자를 독성 시험유형으로 사용하지 않습니다.
    const typeVerified =
      present(type) &&
      present(source?.text) &&
      Number(source?.page) > 0 &&
      source?.scope === "current_experiment";
    const ages = list(group.other_conditions).filter((c) =>
      /exposure initiation|age|연령|개시/i.test(text(c.name)),
    );
    return {
      group_id: group.id,
      substance_count: known ? ids.length : null,
      route_count: routes.length || null,
      routes,
      combination,
      original_combined_exposure: group.combined_exposure,
      combination_reason:
        combination === "single_substance"
          ? "같은 물질의 동위원소·복수 경로는 물질 수를 늘리지 않습니다."
          : "동일 처리군의 서로 다른 물질 동시 처리 여부를 구분합니다.",
      test_type: typeVerified ? type : "미확인",
      test_type_status: typeVerified ? "reported" : "pending",
      test_type_evidence: typeVerified ? source : null,
      test_type_reason: typeVerified
        ? "현재 실험의 명시적 문장과 위치 보존"
        : "현재 실험의 명시적 시험유형 또는 일치하는 시험지침 근거가 필요합니다. 기간만으로 분류하지 않습니다.",
      durations: list(group.durations).flatMap((v) =>
        quantities(v, { kind: "time", field: "durations" }),
      ),
      ages: ages.flatMap((v) =>
        quantities(v.value, { kind: "age", field: v.name }),
      ),
      recovery: quantities(group.recovery_period, {
        kind: "recovery",
        field: "recovery_period",
      }),
      concentrations: list(group.concentrations).flatMap((v) =>
        quantities(v, { field: "concentrations" }),
      ),
      phase: present(group.phase) ? group.phase : "미확인",
    };
  }
  function graphAudit(figure = {}) {
    const s = figure.structure;
    if (!s) return [];
    const findings = [];
    if (s.truncated)
      findings.push({
        code: "truncated",
        message:
          "저장 상한으로 일부 계열·점이 생략되었습니다. 완전 추출이 아닙니다.",
      });
    for (const p of list(s.panels)) {
      const note = flat(p.notes),
        actual = list(p.series).length;
      const match = note.match(
        /(?:범례의\s*)?(\d+)\s*개\s*(?:KEGG\s*)?(?:경로|계열)|(?:all\s+)?(\d+)\s+(?:pathways|series)/i,
      );
      if (match && Number(match[1] || match[2]) !== actual)
        findings.push({
          code: "series_count_mismatch",
          panel: p.id,
          expected: Number(match[1] || match[2]),
          actual,
          message: `패널 ${p.id}: 설명의 계열 ${match[1] || match[2]}개와 저장 계열 ${actual}개가 다릅니다. 원문 대조 전 누락 계열을 생성하지 않습니다.`,
        });
    }
    return findings;
  }
  function photoEligibility(photo, species = {}) {
    if (!photo) return { allowed: false, reason: "확인된 사진이 없습니다." };
    const description = [photo.title, photo.description, photo.note]
      .filter(Boolean)
      .join(" ");
    if (
      /\billustration\b|\blithograph\b|\bengraving\b|\bdrawing\b|삽화|도해 확인|도판/i.test(
        description,
      )
    )
      return {
        allowed: false,
        reason:
          "도해·삽화는 실제 종 사진과 구분하여 사진 표시에서 제외했습니다.",
      };
    const scientific = text(
      photo.matched_scientific_name || photo.accepted_scientific_name,
    ).toLowerCase();
    const names = [
      species.accepted_scientific_name,
      species.scientific_name_reported,
      species.scientific_name,
    ]
      .filter(present)
      .map((v) => text(v).toLowerCase());
    const identity = scientific && names.includes(scientific);
    const license =
      present(photo.license) &&
      present(photo.license_url) &&
      present(photo.page);
    const photoProof =
      photo.image_kind === "photograph" && present(photo.image_kind_evidence);
    return {
      allowed: !!(identity && license && photoProof),
      reason: !identity
        ? "학명·유효명 일치 근거 확인 필요"
        : !license
          ? "사진별 이용조건 확인 필요"
          : !photoProof
            ? "실제 사진 여부 미확인: 원본 링크에서 확인할 수 있습니다."
            : "학명·사진 유형·이용조건 확인",
    };
  }
  function derive(data = {}, rows = []) {
    const chemicals = list(data.toxicants).map(classify),
      groups = list(data.groups).map((g) => exposure(g, data));
    const normalized = [];
    const add = (owner, source, kind, field) =>
      normalized.push(
        ...quantities(source, { kind, field }).map((q) => ({ owner, ...q })),
      );
    for (const g of groups)
      for (const field of ["concentrations", "durations", "ages", "recovery"])
        normalized.push(
          ...g[field].map((q) => ({ owner: `group:${g.group_id}`, ...q })),
        );
    for (const g of list(data.groups))
      add(
        `group:${g.id}`,
        g.water_temperature,
        "temperature",
        "water_temperature",
      );
    for (const o of list(data.organisms)) {
      add(`organism:${o.id}`, o.body_length, "length", "body_length");
      add(`organism:${o.id}`, o.body_weight, "weight", "body_weight");
    }
    for (const x of list(data.toxicants))
      add(`toxicant:${x.id}`, x.particle_size, "diameter", "particle_size");
    rows.forEach((r, i) => {
      add(
        `result:${i + 1}`,
        r.concentration_text ||
          [r.concentration_value, r.concentration_unit]
            .filter(present)
            .join(" "),
        "concentration",
        "concentration",
      );
      add(
        `result:${i + 1}`,
        r.duration_text ||
          [r.duration_value, r.duration_unit].filter(present).join(" "),
        "time",
        "duration",
      );
      const kind =
        present(r.tissue) &&
        /\/(?:g|kg)\b|(?:g|kg)\s*[⁻−-]1/i.test(text(r.value_unit))
          ? "tissue"
          : "response";
      for (const field of [
        "value",
        "mean",
        "median",
        "sd",
        "se",
        "range_min",
        "range_max",
      ])
        if (present(r[field]) && present(r.value_unit))
          add(
            `result:${i + 1}`,
            [r[field], r.value_unit].join(" "),
            kind,
            field,
          );
    });
    return {
      version: VERSION,
      protocol: PROTOCOL,
      source_preserved: true,
      verified: false,
      chemicals,
      groups,
      quantities: normalized,
      graph_issues: list(data.figimgs).flatMap((f) =>
        graphAudit(f).map((issue) => ({ figure: f.label, ...issue })),
      ),
    };
  }
  // 지역별로 비교합니다. 공통 연도가 없거나 과거 국내 값이 없으면 최신 값을 각각 병기합니다.
  function productionSelection(fao = {}) {
    const types = ["capture", "aquaculture"],
      records = [],
      notes = [];
    for (const region of ["world", "korea"]) {
      const available = types.map((type) => {
        const item = fao[type];
        if (!item) return [];
        const series =
          region === "world" ? list(item.series) : list(item.korea_series);
        const values = series
          .filter(
            (p) =>
              Number.isFinite(p.t) &&
              Number.isInteger(Number(p.year)) &&
              p.provisional !== true,
          )
          .map((p) => ({
            year: Number(p.year),
            value: p.t,
            flags: p.flags || {},
            final: p.final === true,
          }));
        if (
          item.provisional !== true &&
          Number.isFinite(item[region]) &&
          Number.isInteger(Number(item.year)) &&
          !series.some((p) => Number(p.year) === Number(item.year))
        )
          values.push({
            year: Number(item.year),
            value: item[region],
            flags: item.flags || {},
            final: item.final === true,
          });
        return values.sort((a, b) => b.year - a.year);
      });
      const confirmedCommon = available[0].find(
        (a) =>
          a.final && available[1].some((b) => b.final && b.year === a.year),
      );
      const common =
        confirmedCommon ||
        available[0].find((a) => available[1].some((b) => b.year === a.year));
      types.forEach((type, i) => {
        const point = common
          ? available[i].find((p) => p.year === common.year)
          : available[i][0];
        records.push({
          region,
          type,
          year: point?.year ?? null,
          value: point?.value ?? null,
          unit: "tonnes live weight",
          flags: point?.flags || {},
          year_basis: confirmedCommon
            ? "latest_common_final"
            : common
              ? "latest_common_reported"
              : "latest_individual_reported",
          final_status: point?.final ? "confirmed" : "unverified",
        });
      });
      if (!common)
        notes.push(
          `${region === "world" ? "세계" : "한국"}: 공통 연도 자료가 없어 항목별 최신 연도를 병기하며 합산하지 않습니다.`,
        );
      if (!confirmedCommon)
        notes.push(
          `${region === "world" ? "세계" : "한국"}: 확정 여부가 명시되지 않은 보고값은 확정 통계로 인증하지 않습니다.`,
        );
    }
    return { records, notes };
  }
  globalThis.FishStandards = Object.freeze({
    VERSION,
    PROTOCOL,
    quantities,
    unitRule,
    particleSize,
    classify,
    auditCas,
    exposure,
    graphAudit,
    photoEligibility,
    derive,
    formatNumber,
    productionSelection,
  });
})();
