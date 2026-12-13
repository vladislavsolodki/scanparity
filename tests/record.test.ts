import { it, expect } from "vitest";
import { createRecord, replay, verify } from "../src/record.js";
import { digest, sha } from "../src/identity.js";
import { type Receipt, evaluate } from "../src/closure.js";
import { at, inputs, matrix } from "./helpers.js";
import type { Inputs } from "../src/experiment.js";

function receipt(d: Inputs): Receipt {
  const scope = {
    execution: "run1",
    configuration: sha("test"),
    collector: "independent",
    property: "marker",
  };
  return {
    version: 1,
    ...scope,
    policy: digest({ ...d.policy, regression: { ...scope, evidence: null } }),
    result: "PASS",
    complete: true,
    repository: d.policy.repository,
    commit: d.head.commit,
    fingerprint: d.head.fingerprint,
    rules: ["source"],
  };
}
function requireRegression(data: Inputs, r: Receipt) {
  const { property, execution, collector, configuration } = receipt(data);
  data.policy.regression = { property, execution, collector, configuration, evidence: digest(r) };
}
it("binds the outcome to a protected receipt digest as well as a trusted verifier", () => {
  const data = inputs(),
    r = receipt(data);
  requireRegression(data, r);
  const m = matrix(data);
  const result = (proof: Receipt | null) => evaluate(data, m, proof, at);
  expect(result(null).regression).toBe("MISSING");
  data.policy.exceptions.push({ rule: "source", candidate: data.head.commit, review: "ticket" });
  expect(result(null).verdict).toBe("BLOCK");
  data.policy.exceptions = [];
  expect(result({ ...r, collector: "self" }).regression).toBe("INAPPLICABLE");
  expect(result(r).verdict).toBe("REVIEW");
  data.policy.budget.executions++;
  expect(result(r).regression).toBe("INAPPLICABLE");
  data.policy.budget.executions--;
  for (const bad of [
    { execution: "other" },
    { property: "wrong" },
    { collector: "self" },
    { configuration: sha("other") },
    { repository: "elsewhere" },
    { commit: data.base.commit },
    { fingerprint: sha("wrong") },
    { rules: ["unrelated"] },
    { complete: false },
    { result: "FAIL" as const },
  ]) {
    const candidate = { ...r, ...bad };
    requireRegression(data, candidate);
    expect(result(candidate).verdict).toBe("BLOCK");
  }
});
it("recomputes decisions and requires separate trust even for internally consistent data", () => {
  const data = inputs();
  const record = createRecord(data, matrix(data), null, at);
  const artifact = { record, expected: record.id };
  expect(replay(JSON.parse(JSON.stringify(record)))).toEqual(record);
  expect(verify(artifact, data, at).applicable).toBe(true);
  expect(() => verify({ ...artifact, expected: sha("forgery") }, data)).toThrow("Untrusted");
  expect(() => replay({ ...record, decision: { verdict: "REVIEW" } })).toThrow();
  expect(() => replay({ ...record, matrix: {} })).toThrow();
  expect(() => replay({ ...record, untrusted: true })).toThrow();
  expect(() => replay({ ...record, id: "a".repeat(1_000_000) })).toThrow();
  for (const key of ["head", "base", "candidate", "original", "policy"] as const) {
    const next = structuredClone(data);
    if (key === "head" || key === "base") next[key].commit = "f".repeat(40);
    else if (key === "policy") next.policy.track = ["analysis"];
    else next[key].rules = sha("changed");
    expect(verify(artifact, next).changes).toEqual([key]);
  }
});
it("reevaluates expiry and scopes reviewed exceptions to the specific candidate", () => {
  const data = inputs();
  const m = matrix(data, "1111");
  data.policy.exceptions.push({
    rule: "source",
    candidate: data.head.commit,
    review: "approved",
    expires: "2026-02-01T00:00:00Z",
  });
  const record = createRecord(data, m, null, at);
  const artifact = { record, expected: record.id };
  expect(record.decision.results[0]?.recommendation).toBe("REVIEWED_EXCEPTION");
  expect(verify(artifact, data, "2026-02-01T00:00:00Z").verdict).toBe("REASSESS");
  expect(verify(artifact, data, at).applicable).toBe(true);
  data.policy.exceptions[0]!.candidate = data.base.commit;
  expect(evaluate(data, m, null, at).verdict).toBe("BLOCK");
});
it("rejects mismatched evidence even when presented as completed", () => {
  const data = inputs();
  const normal = matrix(data);
  for (const change of [
    { source: sha("different") },
    { environment: sha("different") },
    { report: null },
    { report: sha("") },
    { stderr: sha("scanner warning") },
    { code: 1 },
    { rules: [] },
    { scanned: [] },
    { skipped: ["src/a.ts"] },
    { status: "FAILED" as const },
    { execution: normal.A[0]!.execution },
  ]) {
    const m = structuredClone(normal);
    Object.assign(m.D[0]!, change);
    expect(() => createRecord(data, m, null)).toThrow();
  }
  data.head.fingerprint = sha("changed");
  expect(() => createRecord(data, normal, null)).toThrow("Wrong source");
});
