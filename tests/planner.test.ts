import { it, expect } from "vitest";
import { run, rules, inputs, matrix, at } from "./helpers.js";
import { plan, type Prepared } from "../src/planner.js";
import type { Adapter } from "../src/analysis.js";
import { createRecord } from "../src/record.js";
import { evaluate } from "../src/closure.js";
import { sha } from "../src/identity.js";
import { validateMatrix } from "../src/experiment.js";

function setup(): Prepared {
  const data = inputs();
  return {
    inputs: data,
    base: { identity: data.base, blobs: new Map() },
    head: { identity: data.head, blobs: new Map() },
    original: { identity: data.original, rules, executable: "test" },
    candidate: { identity: data.candidate, rules, executable: "test" },
  };
}
const adapter: Adapter = {
  scan: async (s, a) => run(s.identity, a.identity, s.identity.commit.startsWith("a")),
};

it("finishes each repetition before starting the next budgeted scan", async () => {
  const p = setup();
  p.inputs.policy.budget = { executions: 7, milliseconds: 40000, repeats: 2 };
  const order: string[] = [];
  let busy = false;
  const result = await plan(p, {
    async scan(source, analysis, remaining) {
      expect(busy).toBe(false);
      busy = true;
      const row = source === p.base ? "AB" : "CD";
      order.push(row.charAt(analysis === p.original ? 0 : 1));
      const observation = await adapter.scan(source, analysis, remaining);
      busy = false;
      return observation;
    },
  });
  expect(order).toEqual(["A", "A", "D", "D", "B", "B", "C"]);
  expect(result.executions).toBe(7);
  expect(result.matrix.C[1]?.diagnostics).toEqual(["BUDGET"]);
});

it("reuses exact input pairs and agrees with four independent attempts", async () => {
  const p = setup();
  p.inputs.candidate = p.inputs.original;
  p.inputs.policy.candidate = p.inputs.policy.original;
  p.candidate = p.original;
  const full = await plan(p, adapter, { full: true });
  const adaptive = await plan(p, adapter);
  expect(full.executions).toBe(4);
  expect(adaptive.executions).toBe(2);
  expect(evaluate(p.inputs, adaptive.matrix, null, at)).toEqual(
    evaluate(p.inputs, full.matrix, null, at),
  );
  expect(evaluate(p.inputs, adaptive.matrix, null, at).results[0]?.attribution).toBe(
    "SOURCE_ASSOCIATED",
  );
});
it("starts from bounded A and D and resumes only with pinned evidence", async () => {
  const p = setup();
  p.inputs.policy.budget.executions = 2;
  const first = await plan(p, adapter);
  expect(first.matrix.B[0]!.diagnostics).toEqual(["BUDGET"]);
  const record = createRecord(p.inputs, first.matrix, null, at);
  const prior = { record, expected: record.id };
  expect(record.decision.verdict).toBe("BLOCK");
  const next = await plan(p, adapter, { prior });
  expect(next.reused).toBe(2);
  expect(evaluate(p.inputs, next.matrix, null, at).verdict).toBe("REVIEW");
  const changed = setup();
  changed.inputs.head.commit = "f".repeat(40);
  await expect(plan(changed, adapter, { prior })).rejects.toThrow("stale");
  await expect(plan(p, adapter, { prior: { record, expected: sha("bad") } })).rejects.toThrow(
    "Untrusted",
  );
});
it("preserves contradictory repeats and disallows replay as independent trials", async () => {
  const p = setup();
  p.inputs.policy.budget = { executions: 8, milliseconds: 40000, repeats: 2 };
  let n = 0;
  const { matrix: m } = await plan(p, {
    scan: async (s, a) => run(s.identity, a.identity, ++n % 2 === 0),
  });
  const record = createRecord(p.inputs, m, null, at);
  expect(record.decision.results[0]?.attribution).toBe("UNSTABLE");
  await expect(plan(p, adapter, { prior: { record, expected: record.id } })).rejects.toThrow(
    "conflicting",
  );
  m.A[1] = m.A[0]!;
  expect(() => validateMatrix(p.inputs, m)).toThrow("repetition");
});
it("does not execute cancelled or incompatible cells", async () => {
  const p = setup();
  const stop = await plan(p, adapter, { signal: AbortSignal.abort() });
  expect(stop.executions).toBe(0);
  p.inputs.candidate.ids = [];
  const incomplete = await plan(p, adapter);
  expect(incomplete.executions).toBe(2);
  expect(incomplete.matrix.D[0]!.diagnostics).toEqual(["INCOMPATIBLE"]);
  const m = matrix(p.inputs);
  m.B[0]!.status = "UNAVAILABLE";
  m.B[0]!.diagnostics = ["BUDGET"];
  expect(evaluate(p.inputs, m, null, at).verdict).toBe("BLOCK");
});
it("refuses a previously reviewed exception after its expiry", async () => {
  const p = setup();
  p.inputs.policy.exceptions = [
    {
      candidate: p.inputs.head.commit,
      rule: "source",
      review: "approval",
      expires: "2021-01-02T00:00:00Z",
    },
  ];
  const record = createRecord(p.inputs, matrix(p.inputs, "1111"), null, "2021-01-01T00:00:00Z");
  expect(record.decision.verdict).toBe("REVIEW");
  await expect(plan(p, adapter, { prior: { record, expected: record.id } })).rejects.toThrow(
    "stale",
  );
});
it("can use an already completed matching pair to fill an equivalent budget gap", async () => {
  const p = setup();
  p.inputs.candidate = p.inputs.original;
  p.inputs.policy.candidate = p.inputs.policy.original;
  p.candidate = p.original;
  p.inputs.policy.budget.executions = 2;
  const partial = await plan(p, adapter, { full: true });
  const record = createRecord(p.inputs, partial.matrix, null);
  const resumed = await plan(p, adapter, { prior: { record, expected: record.id } });
  expect(resumed.executions).toBe(0);
  expect(evaluate(p.inputs, resumed.matrix, null, at).verdict).toBe("REVIEW");
});
