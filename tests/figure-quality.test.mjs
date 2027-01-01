import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const c = vm.createContext({});
vm.runInContext(
  readFileSync(
    new URL("../assets/js/figure-quality.js", import.meta.url),
    "utf8",
  ),
  c,
);
const Q = c.FishFigureQuality;
const ok = {
  checks: {
    same_figure: true,
    all_panels: true,
    axes_labels_legends: true,
    no_body_text: true,
    readable: true,
  },
  reason: "원본의 모든 패널과 축을 포함합니다.",
};
const args = {
  original: "page",
  crop: "initial",
  box: [0.1, 0.1, 0.9, 0.8],
  context: { label: "Fig. 1", page: 3 },
};
test("a passing actual crop is accepted after only one visual request", async () => {
  let calls = 0;
  const r = await Q.review({
    ...args,
    request: async (p, o) => {
      calls++;
      assert.equal(o.images[1], "initial");
      assert.match(p, /ORIGINAL full PDF/);
      return ok;
    },
    makeCrop: () => assert.fail("no repair"),
  });
  assert.equal(calls, 1);
  assert.equal(r.quality.status, "pass");
  assert.equal(r.quality.human_verified, false);
});
test("one repaired crop must pass a second visual check before replacing the original", async () => {
  let calls = 0;
  const r = await Q.review({
    ...args,
    makeCrop: async () => "fixed",
    request: async (_, o) =>
      ++calls === 1
        ? {
            ...ok,
            checks: { ...ok.checks, all_panels: false },
            suggested_box: [0.05, 0.05, 0.95, 0.85],
          }
        : (assert.equal(o.images[1], "fixed"), ok),
  });
  assert.equal(calls, 2);
  assert.equal(r.crop, "fixed");
  assert.equal(r.quality.status, "repaired_pass");
});
test("failed repair, unknown verdict or API error preserves the initial image without looping", async () => {
  for (const mode of ["failed", "unknown", "error"]) {
    let calls = 0;
    const r = await Q.review({
      ...args,
      makeCrop: async () => "bad",
      request: async () => {
        calls++;
        if (mode === "error") throw new Error("service error");
        return {
          checks: mode === "unknown" ? {} : { ...ok.checks, readable: false },
          reason: "읽을 수 없음",
          suggested_box: [0, 0, 1, 1],
        };
      },
    });
    assert(calls <= 2);
    assert.equal(r.crop, "initial");
    assert.equal(r.quality.status, "needs_review");
  }
});
test("malformed boxes cannot be used and cancellation stops immediately", async () => {
  for (const box of [[0, 0, 1, 2], [0.9, 0, 0.1, 1], ["0", 0, 1, 1], null])
    assert.equal(Q.validBox(box), false);
  await assert.rejects(
    Q.review({
      ...args,
      signal: { aborted: true },
      request: () => assert.fail(),
      makeCrop: () => assert.fail(),
    }),
    { code: "cancelled" },
  );
});
