import { expect, it } from "vitest";
import fc from "fast-check";
import { attribute, type Observation } from "../src/attribution.js";
import { evaluate } from "../src/closure.js";
import { at, inputs, matrix, finding, source } from "./helpers.js";
import { canonical, digest, sha } from "../src/identity.js";
import { policySchema, parseRules } from "../src/policy.js";

const expected = {
  "0000": "UNCHANGED",
  "0001": "JOINT_INTERACTION",
  "0010": "JOINT_INTERACTION",
  "0011": "SOURCE_ASSOCIATED",
  "0100": "JOINT_INTERACTION",
  "0101": "ANALYSIS_ASSOCIATED",
  "0110": "JOINT_INTERACTION",
  "0111": "MULTIPLE_EXPLANATIONS",
  "1000": "MULTIPLE_EXPLANATIONS",
  "1001": "JOINT_INTERACTION",
  "1010": "ANALYSIS_ASSOCIATED",
  "1011": "JOINT_INTERACTION",
  "1100": "SOURCE_ASSOCIATED",
  "1101": "JOINT_INTERACTION",
  "1110": "JOINT_INTERACTION",
  "1111": "UNCHANGED",
};
it.each(Object.entries(expected))("classifies %s as %s", (bits, label) => {
  const data = inputs();
  const result = evaluate(data, matrix(data, bits), null, at);
  expect(result.results[0]?.attribution).toBe(label);
  expect(result.verdict).toBe(bits === "1100" ? "REVIEW" : "BLOCK");
});
it("never treats uncertainty as a binary signal", () => {
  fc.assert(
    fc.property(
      fc.array(fc.constantFrom<Observation>("PRESENT", "NOT_REPORTED"), {
        minLength: 4,
        maxLength: 4,
      }),
      fc.integer({ min: 0, max: 3 }),
      fc.constantFrom<Observation>("RULE_UNAVAILABLE", "UNKNOWN", "SUPPRESSED", "EXECUTION_ERROR"),
      (v, i, x) => {
        v[i] = x;
        expect(attribute(v)).toBe("INCONCLUSIVE");
      },
    ),
  );
  expect(attribute([])).toBe("INCONCLUSIVE");
});
it("rejects mutable, duplicate and unreviewed obligations", () => {
  const { policy } = inputs();
  expect(() => policySchema.parse({ ...policy, track: ["unknown"] })).toThrow();
  expect(() => policySchema.parse({ ...policy, required: ["source", "source"] })).toThrow();
  expect(() => policySchema.parse({ ...policy, exclude: ["../x"] })).toThrow();
  expect(() => parseRules({ rules: [] }, "")).toThrow();
  expect(() => canonical(Infinity)).toThrow();
  expect(() => canonical(undefined)).toThrow();
  expect(digest({ a: 5, b: 1 })).toBe(digest({ b: 1, a: 5 }));
});
it("preserves duplicate and conflicting matches for identity review", () => {
  const data = inputs();
  const m = matrix(data);
  const result = () => evaluate(data, m, null, at).results[0]!;
  m.A[0]!.findings.push(finding());
  expect(result().matches).toEqual(["AMBIGUOUS", "AMBIGUOUS", "UNMATCHED", "UNMATCHED"]);
  expect(result().recommendation).toBe("IDENTITY_REVIEW_REQUIRED");
  m.A[0]!.findings[1]!.anchor = sha("other");
  m.A[0]!.findings.reverse();
  expect(result().matches[1]).toBe("AMBIGUOUS");
  m.A[0]!.findings.reverse();
  m.A[0]!.findings.pop();
  m.B[0]!.findings[0]!.anchor = sha("changed");
  expect(result().recommendation).toBe("IDENTITY_REVIEW_REQUIRED");
  data.policy.correspondence.push({
    rule: "source",
    review: "manual",
    base: data.base.commit,
    candidate: data.head.commit,
    from: digest(finding()),
    to: digest(m.B[0]!.findings[0]),
  });
  expect(result().matches[1]).toBe("SUPPORTED_EQUIVALENCE");
});
it("accepts reviewed migrations and checks native fingerprint conflicts", () => {
  const data = inputs();
  data.candidate.ids[0] = "changed";
  data.policy.migrations.push({ from: "source", to: "changed", review: "change-4" });
  const m = matrix(data);
  m.B[0]!.findings[0]!.rule = "changed";
  const result = () => evaluate(data, m, null, at).results[0]!;
  expect(result().matches[1]).toBe("SUPPORTED_EQUIVALENCE");
  m.A[0]!.findings[0]!.native = sha("a");
  m.B[0]!.findings[0]!.native = sha("b");
  expect(result().matches[1]).toBe("INCOMPATIBLE");
});
it("distinguishes content-preserving moves from lost scope", () => {
  const data = inputs();
  data.head = source("src/b.ts", "source()", "b");
  const m = matrix(data, "1111");
  for (const k of ["C", "D"] as const) m[k][0]!.findings[0]!.path = "src/b.ts";
  expect(evaluate(data, m, null, at).results[0]?.matches[2]).toBe("SUPPORTED_EQUIVALENCE");
  data.head = source("src/b.ts", "other()", "b");
  expect(evaluate(data, matrix(data), null, at).results[0]?.attribution).toBe("SCOPE_CHANGED");
});
it("cannot close on a missing required rule", () => {
  const data = inputs();
  data.candidate.ids.shift();
  const r = evaluate(data, matrix(data, "1000"), null, at);
  expect(r.results[0]?.observations[1]).toBe("RULE_UNAVAILABLE");
  expect(r.verdict).toBe("BLOCK");
});
it("retains explicit suppression, errors, unavailable and incomplete outcomes", () => {
  const data = inputs();
  const m = matrix(data);
  const d = m.D[0]!;
  const observed = () => evaluate(data, m, null, at).results[0]?.observations[3];
  d.status = "INCOMPLETE";
  d.diagnostics = ["SCOPE"];
  expect(observed()).toBe("OUT_OF_SCOPE");
  d.diagnostics = ["TIMEOUT"];
  expect(observed()).toBe("UNKNOWN");
  d.status = "FAILED";
  expect(observed()).toBe("EXECUTION_ERROR");
  d.status = "INCOMPLETE";
  d.findings = [{ ...finding(), suppressed: true }];
  expect(observed()).toBe("SUPPRESSED");
});
it("requires a reviewed migration from a required rule and rejects mapping collisions", () => {
  const { policy } = inputs();
  const migration = { from: "source", to: "changed", review: "approval" };
  expect(policySchema.parse({ ...policy, migrations: [migration] }).migrations).toHaveLength(1);
  for (const invalid of [
    { ...migration, from: "unknown" },
    { ...migration, to: "stable" },
  ]) {
    expect(() => policySchema.parse({ ...policy, migrations: [invalid] })).toThrow();
  }
});
it("refuses a migration that leaves the old identity active", () => {
  const data = inputs();
  data.policy.migrations.push({ from: "source", to: "next", review: "approval" });
  data.candidate.ids.push("next");
  expect(() => evaluate(data, matrix(data), null, at)).toThrow("Coexisting");
});
