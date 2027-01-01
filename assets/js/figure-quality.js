/* 최종 잘라낸 그림을 검사합니다. 보정은 한 번만 하며, 통과하지 않은 수정본은 채택하지 않습니다. */
(() => {
  "use strict";
  const VERSION = "2027-01-01.1";
  const checks = [
    "same_figure",
    "all_panels",
    "axes_labels_legends",
    "no_body_text",
    "readable",
  ];
  function validBox(box) {
    return (
      Array.isArray(box) &&
      box.length === 4 &&
      box.every(
        (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1,
      ) &&
      box[2] - box[0] >= 0.02 &&
      box[3] - box[1] >= 0.02
    );
  }
  function normalize(raw) {
    const reason =
      typeof raw?.reason === "string" ? raw.reason.trim().slice(0, 1500) : "";
    const observed = Object.fromEntries(
      checks.map((k) => [
        k,
        typeof raw?.checks?.[k] === "boolean" ? raw.checks[k] : null,
      ]),
    );
    return {
      checks: observed,
      passed: !!reason && checks.every((k) => observed[k] === true),
      reason: reason || "검사 응답의 근거 또는 판정이 누락되었습니다.",
      suggested_box: validBox(raw?.suggested_box) ? raw.suggested_box : null,
    };
  }
  function prompt({ label, caption, page, box }, retry) {
    return `Inspect the visual quality of a cropped scientific figure. Image 1 is the ORIGINAL full PDF page ${page}; image 2 is the actual crop to be saved.
Target: ${label}. Caption: ${caption || ""}. Current normalized page box: ${JSON.stringify(box)}.
Compare the actual images, not an assumed journal layout. Check the target identity, ALL panels, axes/ticks/labels/legends, absence of unrelated body/caption text, and readability. A figure without axes satisfies axes_labels_legends if its own labels are intact. Do not reject a legitimate multi-panel figure or alter scientific content. If uncertain, use null. Never claim a numeric extraction is correct; this task only checks the crop.
Return JSON {"checks":{"same_figure":true,"all_panels":true,"axes_labels_legends":true,"no_body_text":true,"readable":true},"reason":"brief visual evidence in Korean","suggested_box":null}.
${retry ? "This is the final check. No further repair is permitted." : "If a boundary is wrong and the complete figure is visible on image 1, propose suggested_box=[left,top,right,bottom] normalized to IMAGE 1, including ALL panels and labels. Otherwise use null."}`;
  }
  async function review({
    request,
    original,
    crop,
    box,
    makeCrop,
    context,
    signal,
  }) {
    const attempts = [];
    let current = crop,
      currentBox = box;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (signal?.aborted)
          throw Object.assign(new Error("중지됨"), { code: "cancelled" });
        const result = normalize(
          await request(prompt({ ...context, box: currentBox }, attempt > 0), {
            images: [original, current],
            signal,
            modelTier: "default",
          }),
        );
        attempts.push({ ...result, box: currentBox });
        if (result.passed)
          return {
            crop: current,
            box: currentBox,
            quality: {
              version: VERSION,
              status: attempt ? "repaired_pass" : "pass",
              attempts,
              human_verified: false,
            },
          };
        if (
          attempt ||
          !result.suggested_box ||
          JSON.stringify(result.suggested_box) === JSON.stringify(currentBox)
        )
          break;
        const replacement = await makeCrop(result.suggested_box);
        if (!replacement) break;
        current = replacement;
        currentBox = result.suggested_box;
      } catch (error) {
        if (signal?.aborted || error?.code === "cancelled") throw error;
        attempts.push({
          passed: false,
          reason: String(error?.message || error).slice(0, 500),
          error: true,
          box: currentBox,
        });
        break;
      }
    }
    // 오류·불확실 판정은 최초 이미지를 보존합니다. 반복 호출하거나 성공으로 바꾸지 않습니다.
    return {
      crop,
      box,
      quality: {
        version: VERSION,
        status: "needs_review",
        attempts,
        human_verified: false,
      },
    };
  }
  globalThis.FishFigureQuality = Object.freeze({
    VERSION,
    normalize,
    review,
    validBox,
  });
})();
