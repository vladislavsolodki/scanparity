import { fixture } from "./demo.mjs";
import { compare, replay, verify, prepare, canonical } from "scanparity";
import { writeFileSync } from "node:fs";
import original from "./original.json" with { type: "json" };
import candidate from "./candidate.json" with { type: "json" };
import policy from "./policy.json" with { type: "json" };
import assert from "node:assert/strict";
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
    policy,
    scanner,
  };
  const { record } = await compare(request);
  const text = canonical(record);
  writeFileSync(process.argv[2] ?? "closure.json", text, { flag: "wx", mode: 0o600 });
  const copy = JSON.parse(text);
  assert.equal(replay(copy).id, record.id);
  const status = verify({ record: copy, expected: record.id }, (await prepare(request)).inputs);
  assert.equal(status.applicable, true);
  console.table(
    record.decision.results.map((r) => ({
      rule: r.rule,
      attribution: r.attribution,
      recommendation: r.recommendation,
    })),
  );
  console.log(record.id, status.verdict);
  process.exitCode = status.verdict === "REVIEW" ? 0 : 2;
} finally {
  history.dispose();
}
