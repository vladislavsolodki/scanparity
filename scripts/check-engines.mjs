// Real native comparison and offline validation of the previously authorized Codex reply.
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { compare, digest, investigate, replay } from "../dist/index.js";
import { fixture } from "../examples/demo.mjs";
import original from "../examples/original.json" with { type: "json" };
import candidate from "../examples/candidate.json" with { type: "json" };
import policy from "../examples/policy.json" with { type: "json" };

const { SEMGREP_BIN: scanner, SEMGREP_HISTORICAL: historical } = process.env;
assert(scanner && historical, "Provide both reviewed engines");
const load = (name) => JSON.parse(readFileSync("evidence/" + name + ".json", "utf8"));
const prior = load("codex");
const verifyOnly = process.argv[2] === "--check";
const history = fixture();
function save(name, value) {
  if (verifyOnly) {
    const saved = load(name);
    const check = (old, current) => {
      const record = replay(old);
      assert.deepEqual(record.inputs, current.inputs);
      assert.deepEqual(record.decision, current.decision);
    };
    if (name === "cross-version") check(saved, value);
    else {
      check(saved.before, value.before);
      check(saved.record, value.record);
      for (const field of ["proposalSource", "proposal", "context", "reused", "executions"])
        assert.deepEqual(saved[field], value[field]);
      for (const cell of ["A", "D"])
        assert.deepEqual(saved.before.matrix[cell], saved.record.matrix[cell]);
    }
    return;
  }
  writeFileSync("evidence/" + name + ".json", JSON.stringify(value, null, 2) + "\n");
}
try {
  const request = {
    repository: history.root,
    base: history.base,
    head: history.head,
    original,
    candidate,
    policy,
    scanner,
  };
  const cross = await compare(
    { ...request, scanner: historical, candidateScanner: scanner },
    { full: true },
  );
  assert.equal(cross.record.inputs.original.version, "1.173.0");
  assert.equal(cross.record.inputs.candidate.version, "1.189.0");
  assert.equal(cross.executions, 4);
  assert.deepEqual(replay(cross.record).decision, prior.after);
  save("cross-version", cross.record);
  const limited = {
    ...request,
    policy: { ...policy, budget: { ...policy.budget, executions: 2 } },
  };
  const { record } = await compare(limited);
  assert.deepEqual(record.decision, prior.before);
  const checked = await investigate(limited, { record, expected: record.id }, async (context) => {
    assert.deepEqual(context, prior.context);
    return prior.proposal;
  });
  assert.deepEqual(checked.proposal, prior.proposal);
  assert.deepEqual(replay(checked.record).decision, prior.after);
  assert.equal(checked.executions, 2);
  assert.equal(checked.reused, 2);
  for (const key of ["A", "D"]) assert.deepEqual(checked.record.matrix[key], record.matrix[key]);
  assert.equal(
    new Set(
      Object.values(checked.record.matrix)
        .flat()
        .map((r) => r.execution),
    ).size,
    4,
  );
  save("agent-check", {
    mode: "recorded proposal with fresh scanner runs",
    proposalSource: digest(prior),
    before: record,
    ...checked,
  });
  console.log("Both native versions and recorded agent proposal verified");
} finally {
  history.dispose();
}
