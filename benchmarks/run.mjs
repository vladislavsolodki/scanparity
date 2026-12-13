import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { fixture } from "../examples/demo.mjs";
import { compare, digest, prepare, verify, replay } from "../dist/index.js";
import { evaluate } from "../dist/closure.js";
import { semgrep, emptyRun } from "../dist/semgrep.js";
import { createRecord } from "../dist/record.js";
import { runtime } from "../dist/environment.js";

// Independent expectations from construction of the files and rules.
const truth = {
  source: ["1100", "SOURCE_ASSOCIATED", "ELIGIBLE_FOR_CLOSURE_REVIEW"],
  analysis: ["1010", "ANALYSIS_ASSOCIATED", "DETECTION_CHANGE_REVIEW_REQUIRED"],
  joint: ["1110", "JOINT_INTERACTION", "DETECTION_CHANGE_REVIEW_REQUIRED"],
  multiple: ["1000", "MULTIPLE_EXPLANATIONS", "DETECTION_CHANGE_REVIEW_REQUIRED"],
  rename: ["1111", "UNCHANGED", "KEEP_OPEN"],
  stable: ["1111", "UNCHANGED", "KEEP_OPEN"],
};
const read = (name) => JSON.parse(readFileSync("examples/" + name + ".json", "utf8"));
const scanner = process.env.SEMGREP_BIN ?? join(homedir(), ".local/bin/semgrep");
const raw = { scanner: "Semgrep OSS", node: process.version, truth, cases: {} };
function save(name, value) {
  raw.cases[name] = value;
  writeFileSync("evidence/benchmark.json", JSON.stringify(raw, null, 2) + "\n");
}
function measure(result, start, known = new Set()) {
  const { record, executions, reused } = result;
  const runs = Object.values(record.matrix).flat();
  const ids = new Map(
    runs
      .filter((r) => !known.has(r.execution) && r.status !== "UNAVAILABLE")
      .map((r) => [r.execution, r.scannerMs]),
  );
  const scannerMs = [...ids.values()].reduce((a, b) => a + b, 0);
  const totalMs = Math.round(performance.now() - start);
  assert.equal(ids.size, executions);
  return { executions, reused, scannerMs, totalMs, overheadMs: totalMs - scannerMs, record };
}
async function trial(name, request, options) {
  const start = performance.now();
  const result = await compare(request, options);
  const previous = options?.prior?.record.matrix ?? {};
  const row = measure(
    result,
    start,
    new Set(
      Object.values(previous)
        .flat()
        .map((r) => r.execution),
    ),
  );
  save(name, row);
  assert.deepEqual(replay(result.record).decision, result.record.decision);
  return result.record;
}
// A two-report comparison can accurately identify persisted, absent and moved
// markers. It does not get to see either counterfactual.
async function endpoints(request) {
  const start = performance.now();
  const p = await prepare(request);
  const before = await semgrep.scan(p.base, p.original, 30000);
  const after = await semgrep.scan(p.head, p.candidate, 30000);
  assert.equal(await runtime(p.original.executable), p.original.identity.runtime);
  const missing = (source, analysis) =>
    emptyRun(digest(source.identity), digest(analysis.identity), "BUDGET");
  const record = createRecord(
    p.inputs,
    {
      A: [before],
      D: [after],
      B: [missing(p.base, p.candidate)],
      C: [missing(p.head, p.original)],
    },
    null,
  );
  const delta = before.findings.map((item) => {
    const matches = after.findings.filter((f) => f.rule === item.rule && f.anchor === item.anchor);
    if (!matches.length) return [item.rule, "NO_LONGER_REPORTED"];
    if (matches.length > 1) return [item.rule, "AMBIGUOUS"];
    return [item.rule, matches[0].path === item.path ? "PERSISTS" : "MOVED"];
  });
  save("endpoints", { ...measure({ record, executions: 2, reused: 0 }, start), delta });
  return { record, expected: record.id };
}
function verifyTruth(record) {
  for (const result of record.decision.results) {
    const bits = result.observations
      .map((s) => ({ PRESENT: "1", NOT_REPORTED: "0" })[s] ?? "?")
      .join("");
    assert.deepEqual([bits, result.attribution, result.recommendation], truth[result.rule]);
  }
}
async function regression(f, request, observation) {
  const head = observation.inputs.head;
  const expected = "analysis();\nfunction end() { joint(); }\nstable();";
  const actual = f.git("show", f.head + ":src/markers.ts");
  // Stand-in trusted reference collector for the exact synthetic file property.
  const receipt = {
    version: 1,
    property: "expected-marker-source",
    configuration: digest(expected),
    collector: "fixture-check",
    execution: "direct-read-1",
    repository: "synthetic",
    commit: f.head,
    fingerprint: head.fingerprint,
    rules: ["source"],
    complete: true,
    result: actual === expected ? "PASS" : "FAIL",
  };
  const { property, configuration, collector, execution } = receipt;
  const policy = {
    ...request.policy,
    track: ["source"],
    regression: { property, configuration, collector, execution, evidence: null },
  };
  receipt.policy = digest(policy);
  policy.regression.evidence = digest(receipt);
  const record = await trial("receipt", { ...request, policy }, { receipt });
  const missing = evaluate(record.inputs, record.matrix, null, record.at);
  const wrong = evaluate(record.inputs, record.matrix, { ...receipt, commit: f.base }, record.at);
  const pin = { record, expected: record.id };
  const applicability = [
    verify(pin, record.inputs),
    verify(pin, { ...record.inputs, head: record.inputs.base }),
    verify(pin, { ...record.inputs, candidate: record.inputs.original }),
    verify(pin, { ...record.inputs, policy: request.policy }),
  ];
  save("applicability", { missing, wrong, applicability });
  assert.equal(record.decision.verdict, "REVIEW");
  assert.deepEqual([missing.verdict, wrong.verdict], ["BLOCK", "BLOCK"]);
  assert.deepEqual(
    applicability.map((a) => a.applicable),
    [true, false, false, false],
  );
}
async function synthetic(f) {
  const policy = read("policy"),
    original = read("original"),
    candidate = read("candidate");
  const request = {
    repository: f.root,
    base: f.base,
    head: f.head,
    policy,
    original,
    candidate,
    scanner,
  };
  const prior = await endpoints(request);
  const full = await trial("full", request, { full: true });
  const adaptive = await trial("adaptive", request, { prior });
  verifyTruth(full);
  verifyTruth(adaptive);
  assert.deepEqual(full.decision, adaptive.decision);
  const repeated = await trial("repeats", {
    ...request,
    policy: { ...policy, budget: { ...policy.budget, executions: 8, repeats: 2 } },
  });
  verifyTruth(repeated);
  assert.equal(repeated.decision.stability, "CONSISTENT");
  const unchanged = {
    ...request,
    candidate: original,
    policy: { ...policy, candidate: policy.original },
  };
  const same = await trial("sameFull", unchanged, { full: true });
  const shorter = await trial("sameAdaptive", unchanged);
  assert.deepEqual(same.decision, shorter.decision);
  const incomplete = await trial("limited", {
    ...request,
    policy: { ...policy, budget: { ...policy.budget, executions: 2 } },
  });
  assert.equal(incomplete.decision.complete, false);
  const removed = { rules: candidate.rules.slice(1) };
  const unsupported = await trial("missingRule", {
    ...request,
    candidate: removed,
    policy: { ...policy, candidate: digest(removed) },
  });
  assert.equal(unsupported.decision.verdict, "BLOCK");
  await regression(f, request, full);
  writeFileSync(join(f.root, "src/extra.ts"), "source();\nsource();\n");
  f.git("add", "src");
  f.git("commit", "-qm", "duplicate");
  const duplicate = await trial("duplicate", { ...request, head: f.git("rev-parse", "HEAD") });
  assert.equal(duplicate.decision.results[0].recommendation, "IDENTITY_REVIEW_REQUIRED");
}
const f = fixture();
try {
  await synthetic(f);
} finally {
  f.dispose();
}
if (process.argv[2]) {
  const original = {
    rules: [
      {
        id: "schema-marker",
        languages: ["typescript"],
        pattern: "z.literal(2)",
        message: "Version marker",
        severity: "INFO",
      },
    ],
  };
  const policy = {
    ...read("policy"),
    repository: "originwarrant",
    original: digest(original),
    candidate: digest(original),
    required: ["schema-marker"],
    track: ["schema-marker"],
  };
  await trial("public", {
    repository: process.argv[2],
    base: "eef203cf4930ec23b92e4ca3b0c42ef2d1dce68d",
    head: "25872e87c15c0cc5228cd87fb8725182e5965de6",
    scanner,
    original,
    candidate: original,
    policy,
  });
}
