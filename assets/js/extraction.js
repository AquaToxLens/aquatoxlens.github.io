/* 큰 표의 출력 한도를 줄이고 실패한 작업만 다시 처리하는 공통 도우미입니다. */
(() => {
  const copy = (value) =>
    value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const pageNumbers = (values, count = Infinity) =>
    [
      ...new Set(
        (Array.isArray(values) ? values : []).filter(
          (page) => Number.isInteger(page) && page >= 1 && page <= count,
        ),
      ),
    ].sort((a, b) => a - b);
  const labelKey = (value) =>
    typeof value === "string"
      ? value
          .trim()
          .toLowerCase()
          .replace(/^figure\b/, "fig")
          .replace(/[.\s]+/g, "")
      : "";
  function scopePages(task, overview, pageCount) {
    if (Object.hasOwn(task, "output_pages"))
      return pageNumbers(task.output_pages, pageCount);
    const cited = [];
    for (const key of ["figures", "tables"]) {
      const labels = new Set(
        (Array.isArray(task[key]) ? task[key] : [])
          .map(labelKey)
          .filter(Boolean),
      );
      for (const entry of Array.isArray(overview?.[key]) ? overview[key] : [])
        if (labels.has(labelKey(entry?.label)))
          cited.push(
            entry.page,
            ...(Array.isArray(entry.pages) ? entry.pages : []),
          );
    }
    return pageNumbers(
      [...(Array.isArray(task.pages) ? task.pages : []), ...cited],
      pageCount,
    );
  }

  function endpointTask(section) {
    return {
      ...section,
      kind: "endpoint",
      part: "endpoint",
      task_id: `${section.id}::endpoint`,
    };
  }

  function tasks(sections, { includeEndpointTasks = false } = {}) {
    return sections.flatMap((section) => {
      const tables = [...new Set(section.tables || [])];
      // 실제 분석값에 직접 endpoint가 있으면 분석 완료 후 별도 작업을 추가합니다.
      // includeEndpointTasks는 저장된 재시도 작업의 검증에만 사용합니다.
      if (["integrated", "prediction"].includes(section.kind))
        return includeEndpointTasks
          ? [{ ...section, task_id: section.id }, endpointTask(section)]
          : [{ ...section, task_id: section.id }];
      if (section.kind !== "endpoint" || tables.length < 2)
        return [{ ...section, task_id: section.id }];
      return [
        {
          ...section,
          tables: [],
          part: "text",
          task_id: `${section.id}::text`,
        },
        ...tables.map((table) => ({
          ...section,
          figures: [],
          tables: [table],
          part: "table",
          target_table: table,
          task_id: `${section.id}::table:${table}`,
        })),
      ];
    });
  }

  /** 출력 한도 복구만을 위한 제한된 쪽 분할입니다. 원문 맥락은 자식에도 그대로 남깁니다. */
  function splitTask(task, overview, pageCount) {
    if (!task || !Number.isInteger(pageCount) || pageCount < 1) return [];
    const depth = task.recovery_depth ?? 0;
    const parent = task.task_id || task.id;
    if (
      typeof parent !== "string" ||
      !parent ||
      !Number.isInteger(depth) ||
      depth < 0 ||
      depth >= 2
    )
      return [];
    // 이미 분할한 범위를 원래 섹션 쪽으로 다시 넓히면 성공한 자식과 중복됩니다.
    const pages = scopePages(task, overview, pageCount);
    if (pages.length < 2) return [];
    const middle = Math.ceil(pages.length / 2);
    return [pages.slice(0, middle), pages.slice(middle)].map((outputPages) => ({
      ...copy(task),
      task_id: `${parent}::pages:${outputPages.join(",")}`,
      recovery_parent: parent,
      recovery_root: task.recovery_root || parent,
      recovery_depth: depth + 1,
      output_pages: outputPages,
    }));
  }

  // 같은 캡션·원문 근거를 행마다 반복하지 않고 응답에서 한 번만 받습니다.
  // 저장할 때에는 다시 각 행에 펼치므로 기존 JSON·Excel 형식은 유지됩니다.
  const SHARED_EVIDENCE_FIELDS = new Set([
    "source_text",
    "source_page",
    "source_line",
    "figure_table",
    "value_source",
    "evidence_sources",
    "missing_reason",
    "graph_uncertainty",
    "graph_details",
  ]);
  function expandEvidence(output, rows, allowedColumns) {
    if (
      !Object.hasOwn(output, "evidence") &&
      !rows.some((row) => Object.hasOwn(row, "evidence_id"))
    )
      return rows;
    if (!Array.isArray(output.evidence))
      throw new Error("공통 근거 evidence 배열이 없습니다.");
    const allowed = new Set(allowedColumns);
    const evidence = new Map();
    for (const entry of output.evidence) {
      if (
        !entry ||
        typeof entry !== "object" ||
        Array.isArray(entry) ||
        typeof entry.id !== "string" ||
        !/^[A-Za-z][\w-]{0,63}$/.test(entry.id) ||
        evidence.has(entry.id) ||
        Object.keys(entry).some(
          (key) =>
            key !== "id" &&
            (!SHARED_EVIDENCE_FIELDS.has(key) || !allowed.has(key)),
        )
      )
        throw new Error(
          "공통 근거 ID가 중복되었거나 근거 필드가 올바르지 않습니다.",
        );
      evidence.set(
        entry.id,
        Object.fromEntries(
          Object.entries(entry).filter(([key]) => key !== "id"),
        ),
      );
    }
    const clone = (value) => JSON.parse(JSON.stringify(value));
    return rows.map((row) => {
      const { evidence_id: id, ...own } = row;
      if (id === null || id === undefined || id === "") return own;
      if (typeof id !== "string" || !evidence.has(id))
        throw new Error("결과 행이 존재하지 않는 공통 근거 ID를 참조합니다.");
      // 명시한 행별 값(0·빈 문자열·null 포함)은 공통 근거로 덮어쓰지 않습니다.
      return { ...clone(evidence.get(id)), ...own };
    });
  }

  function resultRows(output, allowedColumns) {
    if (!output || !Array.isArray(output.rows))
      throw new Error("모델 응답에 rows 배열이 없습니다.");
    if (!Object.hasOwn(output, "columns")) {
      if (
        output.rows.some(
          (row) => !row || typeof row !== "object" || Array.isArray(row),
        )
      )
        throw new Error("결과 행 형식이 올바르지 않습니다.");
      return expandEvidence(output, output.rows, allowedColumns);
    }
    const columns = output.columns;
    const allowed = new Set(allowedColumns);
    if (
      !Array.isArray(columns) ||
      // 빈 결과는 열도 비어 있을 수 있습니다. 행이 하나라도 있으면 열 정의가 필요합니다.
      (!columns.length && output.rows.length > 0) ||
      new Set(columns).size !== columns.length ||
      columns.some(
        (column) =>
          (!allowed.has(column) && column !== "evidence_id") ||
          ["__proto__", "prototype", "constructor"].includes(column),
      )
    )
      throw new Error("결과 열 이름이 누락되었거나 중복·미지원 열이 있습니다.");
    const rows = output.rows.map((row) => {
      if (!Array.isArray(row) || row.length !== columns.length)
        throw new Error(
          "결과 행의 값 개수가 열 개수와 다릅니다. 부분 행은 저장하지 않습니다.",
        );
      return Object.fromEntries(
        columns.map((column, index) => [column, row[index]]),
      );
    });
    return expandEvidence(output, rows, allowedColumns);
  }

  // 표의 일부 행을 버리거나 짧은 행을 빈 값으로 채워 성공으로 처리하지 않습니다.
  function tableData(output) {
    const scalar = (value) =>
      value === null || ["string", "number", "boolean"].includes(typeof value);
    if (
      !output ||
      !Array.isArray(output.columns) ||
      !output.columns.length ||
      !output.columns.every(scalar) ||
      !Array.isArray(output.rows) ||
      !output.rows.length
    )
      throw new Error("표 응답에 열 제목과 데이터 행이 없습니다.");
    if (
      output.rows.some(
        (row) =>
          !Array.isArray(row) ||
          row.length !== output.columns.length ||
          !row.every(scalar),
      )
    )
      throw new Error(
        "표 응답의 행 형식이나 열 개수가 맞지 않습니다. 일부 셀을 버리지 않고 이 표를 실패로 남겼습니다.",
      );
    return {
      columns: output.columns.map((value) => String(value ?? "")),
      rows: output.rows.map((row) => row.map((value) => String(value ?? ""))),
    };
  }

  // 다시 추출한 항목이 실패하면 이전 성공본과 사람 검증 상태를 통째로 보존합니다.
  // 새로 성공한 항목은 그대로 채택하고 실패 여부는 별도 메타데이터로 알립니다.
  function mergeFigureRetry(previous, next) {
    const data = copy(next),
      failures = [];
    for (const [key, kind] of [
      ["figimgs", "figure"],
      ["tabledata", "table"],
    ]) {
      if (!Array.isArray(data[key])) continue;
      data[key] = data[key].map((item) => {
        const error =
          kind === "table"
            ? item.error
            : /^처리 실패:/.test(item.reason || "")
              ? item.reason
              : "";
        if (!error) return item;
        const prior = (previous[key] || []).find(
          (entry) =>
            entry.label === item.label &&
            (kind === "figure"
              ? entry.keep &&
                entry.url &&
                !/^처리 실패:/.test(entry.reason || "")
              : !entry.error &&
                entry.columns?.length &&
                Array.isArray(entry.rows)),
        );
        failures.push({
          kind,
          label: item.label,
          error: String(error),
          retained_previous: Boolean(prior),
        });
        return prior ? copy(prior) : item;
      });
    }
    return { data, failures };
  }

  const endpointLabel = new RegExp(
    String.raw`\b(?:EC|LC|IC|LD)\s*50\b|\b(?:NOEC|LOEC|NOAEL|LOAEL|BMD)\b|growth inhibition|development inhibition|mortality|surviv(?:al|orship)|lethality|성장\s*저해|발달\s*저해|생존|치사`,
    "i",
  );
  function hasDirectEndpointValues(analyses, section) {
    const pages = Array.isArray(section.output_pages)
      ? new Set(section.output_pages)
      : null;
    return (analyses || []).some(
      (analysis) =>
        (analysis.extraction_task === section.id ||
          analysis.extraction_task?.startsWith(`${section.id}::pages:`) ||
          analysis.section === `${section.id} ${section.title}`) &&
        (!pages || pages.has(Number(analysis.source_page))) &&
        (analysis.values || []).some((value) =>
          endpointLabel.test(String(value?.label || "")),
        ),
    );
  }

  function retryPlan(data, rows) {
    const review = data.review_structure === true;
    // 예전 버전에서 통합 분석만 성공해 결과 행이 비었던 저장본을 보완합니다.
    // 직접 측정 endpoint가 분석값에 보이는 절만 추가하며 기존 분석은 지우지 않습니다.
    const missingEndpointTasks =
      !review &&
      data.meta?.status === "complete" &&
      !data.meta?.failed_sections?.length &&
      !data.meta?.failed_tasks?.length &&
      Array.isArray(data.meta?.section_tasks)
        ? (data.results_sections || [])
            .filter((section) =>
              ["integrated", "prediction"].includes(section.kind),
            )
            .filter((section) =>
              data.meta.section_tasks.some(
                (task) => task?.task_id === section.id,
              ),
            )
            .filter(
              (section) =>
                !data.meta.section_tasks.some(
                  (task) => task?.task_id === `${section.id}::endpoint`,
                ) &&
                !(rows || []).some(
                  (row) =>
                    row.extraction_task === section.id ||
                    row.extraction_task?.startsWith(`${section.id}::`) ||
                    row.section === `${section.id} ${section.title}`,
                ) &&
                hasDirectEndpointValues(data.analyses, section),
            )
            .map(endpointTask)
        : [];
    if (missingEndpointTasks.length)
      return {
        pendingReviewReferences: false,
        pendingReviewFindings: false,
        canRetry: true,
        tasks: copy(missingEndpointTasks),
        retainedRows: (rows || []).slice(),
        retainedAnalyses: (data.analyses || []).slice(),
        retainedStudies: (data.reviewed_studies || []).slice(),
      };
    const pendingReviewReferences =
      review &&
      ((data.meta?.failed_sections || []).includes("references") ||
        (data.reviewed_studies || []).some(
          (study) => study.reference_status === "pending",
        ));
    const pendingReviewFindings =
      review && (data.meta?.failed_sections || []).includes("findings");
    const retryState = (pending) => ({
      pendingReviewReferences,
      pendingReviewFindings,
      canRetry:
        pending.length > 0 || pendingReviewReferences || pendingReviewFindings,
    });
    const sourceSections = review
      ? data.review_sections?.length
        ? data.review_sections
        : [{ id: "all", title: "본문 전체" }]
      : data.results_sections?.length
        ? data.results_sections
        : [{ id: "all", title: "결과 전체", kind: "endpoint" }];
    const sectionTasks = (sections) =>
      review
        ? sections.map((section) => ({ ...section, task_id: section.id }))
        : tasks(sections);
    const definitions = data.meta?.section_tasks;
    if (Array.isArray(definitions)) {
      const roots = new Map(
        (
          review
            ? sectionTasks(sourceSections)
            : tasks(sourceSections, { includeEndpointTasks: true })
        ).map((task) => [task.task_id, task]),
      );
      const ignored = new Set([
        "task_id",
        "output_pages",
        "recovery_parent",
        "recovery_root",
        "recovery_depth",
      ]);
      const canonical = (value) =>
        Array.isArray(value)
          ? value.map(canonical)
          : value && typeof value === "object"
            ? Object.fromEntries(
                Object.keys(value)
                  .sort()
                  .map((key) => [key, canonical(value[key])]),
              )
            : value;
      const context = (task) =>
        JSON.stringify(
          canonical(
            Object.fromEntries(
              Object.entries(task).filter(([key]) => !ignored.has(key)),
            ),
          ),
        );
      const seen = new Set();
      const valid = definitions.filter((task) => {
        if (
          !task ||
          typeof task !== "object" ||
          typeof task.task_id !== "string" ||
          seen.has(task.task_id)
        )
          return false;
        const root = roots.get(task.recovery_root || task.task_id);
        if (!root || context(root) !== context(task)) return false;
        if (task.task_id !== root.task_id) {
          const pages = pageNumbers(task.output_pages);
          const scope = new Set(
            scopePages(
              root,
              data,
              Number.isInteger(data.meta.pages) ? data.meta.pages : Infinity,
            ),
          );
          if (
            ![1, 2].includes(task.recovery_depth) ||
            !pages.length ||
            pages.some((page) => !scope.has(page)) ||
            JSON.stringify(pages) !== JSON.stringify(task.output_pages) ||
            typeof task.recovery_parent !== "string" ||
            !(
              task.recovery_parent === root.task_id ||
              task.recovery_parent.startsWith(root.task_id + "::pages:")
            ) ||
            task.task_id !== `${task.recovery_parent}::pages:${pages.join(",")}`
          )
            return false;
        }
        seen.add(task.task_id);
        return true;
      });
      const leaves = valid.filter(
        (task) =>
          !valid.some(
            (other) =>
              other !== task &&
              other.task_id.startsWith(task.task_id + "::pages:"),
          ),
      );
      const pending = leaves.filter((task) =>
        Array.isArray(data.meta.failed_tasks)
          ? data.meta.failed_tasks.includes(task.task_id)
          : (data.meta.failed_sections || []).includes(task.id),
      );
      const ids = new Set(pending.map((task) => task.task_id));
      // 출처 없는 옛 행은 어느 자식 범위인지 알 수 없으므로 추측해 삭제하지 않습니다.
      const retain = (row) =>
        !row.extraction_task || !ids.has(row.extraction_task);
      return {
        ...retryState(pending),
        tasks: copy(pending),
        retainedRows: rows.filter(retain),
        retainedAnalyses: (data.analyses || []).filter(retain),
        retainedStudies: (data.reviewed_studies || []).filter(retain),
      };
    }
    const sections = sourceSections.filter((section) =>
      (data.meta?.failed_sections || []).includes(section.id),
    );
    const failedTasks = data.meta?.failed_tasks;
    const pending = sectionTasks(sections).filter(
      (task) => !failedTasks?.length || failedTasks.includes(task.task_id),
    );
    const ids = new Set(pending.map((task) => task.task_id));
    const pendingSections = sections.filter((section) =>
      pending.some((task) => task.id === section.id),
    );
    const retain = (row) =>
      row.extraction_task
        ? !ids.has(row.extraction_task)
        : !pendingSections.some(
            (section) => row.section === `${section.id} ${section.title}`,
          );
    return {
      ...retryState(pending),
      tasks: pending,
      retainedRows: rows.filter(retain),
      retainedAnalyses: (data.analyses || []).filter(retain),
      retainedStudies: (data.reviewed_studies || []).filter(retain),
    };
  }

  function callsForRun(calls, run) {
    return calls.map((call) => ({
      ...copy(call),
      prompt_version: call.prompt_version || run.prompt_version,
      context_mode: call.context_mode || run.context_mode,
      run_started_at: call.run_started_at || run.started_at,
    }));
  }

  // 재시도는 최초 그림/개요 메타데이터를 덮지 않고 별도 실행 이력으로 남깁니다.
  function retryMetadata(previous, run, failedSections, failedTasks) {
    const previousTasks = Array.isArray(previous.section_tasks)
      ? previous.section_tasks
      : [];
    const runTasks = Array.isArray(run.section_tasks) ? run.section_tasks : [];
    const replacements = new Map(
      [...previousTasks, ...runTasks]
        .filter((task) => task && typeof task.task_id === "string")
        .map((task) => [task.task_id, copy(task)]),
    );
    const removed = new Set();
    for (const task of runTasks) {
      if (task.recovery_root && task.recovery_root !== task.task_id)
        removed.add(task.recovery_root);
      let parent = task.recovery_parent;
      while (typeof parent === "string" && parent && !removed.has(parent)) {
        removed.add(parent);
        parent = replacements.get(parent)?.recovery_parent;
      }
    }
    for (const event of Array.isArray(run.recovery_history)
      ? run.recovery_history
      : [])
      if (
        event?.task_id &&
        (event.children || []).some((child) =>
          runTasks.some(
            (task) =>
              task.task_id === child ||
              task.task_id?.startsWith(child + "::pages:"),
          ),
        )
      )
        removed.add(event.task_id);
    const hasDefinitions =
      Array.isArray(previous.section_tasks) || Array.isArray(run.section_tasks);
    const hasRecovery =
      Array.isArray(previous.recovery_history) ||
      Array.isArray(run.recovery_history);
    return {
      ...copy(previous),
      latest_prompt_version: run.prompt_version,
      status: failedSections.length ? "partial" : "complete",
      api_calls: [
        ...callsForRun(previous.api_calls || [], previous),
        ...callsForRun(run.api_calls || [], run),
      ],
      retry_history: [
        ...copy(previous.retry_history || []),
        { ...copy(run), failed_tasks: [...failedTasks] },
      ],
      ...(hasDefinitions
        ? {
            section_tasks: [...replacements.values()].filter(
              (task) => !removed.has(task.task_id),
            ),
          }
        : {}),
      ...(hasRecovery
        ? {
            recovery_history: [
              ...copy(previous.recovery_history || []),
              ...copy(run.recovery_history || []),
            ],
          }
        : {}),
      failed_sections: [...new Set(failedSections)],
      failed_tasks: [...new Set(failedTasks)],
    };
  }
  globalThis.FishExtraction = Object.freeze({
    tasks,
    endpointTask,
    splitTask,
    hasDirectEndpointValues,
    resultRows,
    tableData,
    mergeFigureRetry,
    retryPlan,
    callsForRun,
    retryMetadata,
  });
})();
