import assert from "node:assert/strict";
import { compare, investigate } from "scanparity";
import { fixture } from "./demo.mjs";
import policy from "./policy.json" with { type: "json" };
import original from "./original.json" with { type: "json" };
import candidate from "./candidate.json" with { type: "json" };

const scanner = process.env.SEMGREP_BIN;
assert(scanner, "Set SEMGREP_BIN to the approved executable");
const history = fixture();
try {
  const request = {
    repository: history.root,
    base: history.base,
    head: history.head,
    original,
    candidate,
    scanner,
    policy: { ...policy, budget: { ...policy.budget, executions: 2 } },
  };
  const { record } = await compare(request);
  // Only a controller that collected the record may take its ID from memory like this.
  const prior = { record, expected: record.id };
  const result = await investigate(request, prior, async ({ allowed, missing }) => ({
    action: allowed,
    cells: missing,
  }));
  console.log(
    JSON.stringify(
      {
        provider: "deterministic",
        task: result.context,
        proposal: result.proposal,
        executions: result.executions,
        reused: result.reused,
        verdict: result.record.decision.verdict,
      },
      null,
      2,
    ),
  );
  process.exitCode = result.record.decision.verdict === "REVIEW" ? 0 : 2;
} finally {
  history.dispose();
}
