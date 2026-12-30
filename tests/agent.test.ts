import { it, expect } from "vitest";
import { fixture } from "../examples/demo.mjs";
import { at, example, inputs, matrix, policyForScanner, scanner } from "./helpers.js";
import { authorize, investigate, task } from "../src/agent.js";
import { compare } from "../src/compare.js";
import { createRecord } from "../src/record.js";

it("rejects extra actions, weakened scope, repeated targets and unsolicited approval", () => {
  const data = inputs();
  const record = createRecord(data, matrix(data), null, at);
  expect(() => task({ record, expected: record.id })).toThrow("No budget");
  const context = {
    allowed: "COLLECT_MISSING",
    issue: "INCOMPLETE_MATRIX",
    missing: ["B", "C"],
  } as const;
  for (const response of [
    { action: "APPROVE" },
    { action: context.allowed, cells: ["A"] },
    { action: context.allowed, cells: ["B", "C"], approved: true },
    { action: context.allowed, cells: ["B", "B"] },
  ]) {
    expect(() => authorize({ ...context, missing: [...context.missing] }, response)).toThrow();
  }
});
it("uses a deterministic proposer with genuine A/D then B/C Semgrep evidence", async () => {
  const f = fixture();
  try {
    const policy = await policyForScanner();
    policy.budget.executions = 2;
    const request = {
      repository: f.root,
      base: f.base,
      head: f.head,
      policy,
      original: example("original"),
      candidate: example("candidate"),
      scanner,
    };
    const { record } = await compare(request);
    expect(record.decision.verdict).toBe("BLOCK");
    const prior = { record, expected: record.id };
    await expect(
      investigate(request, prior, () => new Promise(() => {}), AbortSignal.timeout(50)),
    ).rejects.toThrow("cancelled");
    await expect(
      investigate(request, prior, async (context) => {
        context.missing.push("D");
        return { action: context.allowed, cells: context.missing };
      }),
    ).rejects.toThrow("Unauthorized");
    const next = await investigate(request, prior, async (context) => {
      expect(context).toEqual({
        allowed: "COLLECT_MISSING",
        issue: "INCOMPLETE_MATRIX",
        missing: ["B", "C"],
      });
      return { action: context.allowed, cells: context.missing };
    });
    expect(next.executions).toBe(2);
    expect(next.reused).toBe(2);
    expect(next.record.decision.results.map((r) => r.attribution)).toEqual([
      "SOURCE_ASSOCIATED",
      "ANALYSIS_ASSOCIATED",
      "MULTIPLE_EXPLANATIONS",
      "JOINT_INTERACTION",
      "UNCHANGED",
      "UNCHANGED",
    ]);
    expect(next.record.decision.verdict).toBe("BLOCK");
    expect(next.record.decision.results[5]?.matches[3]).toBe("SUPPORTED_EQUIVALENCE");
  } finally {
    f.dispose();
  }
});
