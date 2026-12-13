// This harness and its disposable Git fixture are copied into a clean npm consumer.
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { writeFileSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { replay, prepare, verify } from "scanparity";
import { fixture } from "../examples/demo.mjs";

const scanner = process.env.SEMGREP_BIN;
const historical = process.env.SEMGREP_HISTORICAL;
assert(scanner && historical);
const nodeBin = dirname(process.execPath);
const npx = realpathSync(join(nodeBin, "npx"));
const cli = realpathSync("node_modules/.bin/scanparity");
const env = { ...process.env, PATH: nodeBin + ":/usr/bin:/bin" };
const samples = "node_modules/scanparity/examples/";
const read = (name) => JSON.parse(readFileSync(samples + name + ".json", "utf8"));
function invoke(expected, ...args) {
  const result = spawnSync(process.execPath, [npx, "--no-install", "scanparity", ...args], {
    env,
    timeout: 60000,
    encoding: "utf8",
    maxBuffer: 4000000,
  });
  assert.equal(result.status, expected, result.stderr);
  return result.stdout;
}
assert.match(invoke(0, "--help"), /verify/u);
assert.equal(spawnSync(cli, ["--help"], { env, encoding: "utf8", timeout: 10000 }).status, 0);
const demo = spawnSync(process.execPath, [samples + "run.mjs", "closure.json"], {
  timeout: 60000,
  encoding: "utf8",
});
assert.equal(demo.status, 2, demo.stderr);
const mixed = replay(JSON.parse(readFileSync("closure.json", "utf8")));
assert.equal(mixed.decision.verdict, "BLOCK");
assert.match(invoke(2, "replay", "--record", "closure.json", "--markdown"), /BLOCK/u);
invoke(1, "verify");
const demoAgent = spawnSync(process.execPath, [samples + "investigate.mjs"], {
  timeout: 60000,
  encoding: "utf8",
});
assert.equal(demoAgent.status, 2, demoAgent.stderr);
const agent = JSON.parse(demoAgent.stdout);
assert.deepEqual(agent.proposal, { action: "COLLECT_MISSING", cells: ["B", "C"] });
assert.equal(agent.executions, 2);
assert.equal(agent.reused, 2);
assert.equal(agent.verdict, "BLOCK");
const f = fixture();
try {
  const original = read("original"),
    candidate = read("candidate");
  const policy = { ...read("policy"), track: ["source"] };
  writeFileSync("trusted.json", JSON.stringify(policy));
  const config = [
    "--policy",
    "trusted.json",
    "--original",
    samples + "original.json",
    "--candidate",
    samples + "candidate.json",
  ];
  invoke(0, "validate", ...config);
  for (const name of ["original", "candidate"]) {
    assert.equal(
      JSON.parse(invoke(0, "digest", "--file", samples + name + ".json")).digest,
      policy[name],
    );
  }
  const revisions = ["--repo", f.root, "--base", f.base, "--head", f.head, "--scanner", scanner];
  const flags = [...config, ...revisions];
  const mixedConfig = config.map((v) => (v === "trusted.json" ? samples + "policy.json" : v));
  invoke(0, "validate", ...mixedConfig);
  const mixedFlags = [...mixedConfig, ...revisions];
  const markdown = invoke(2, "compare", ...mixedFlags, "--out", "comparison.json", "--markdown");
  assert.match(markdown, /BLOCK/u);
  const comparisonRecord = replay(JSON.parse(readFileSync("comparison.json", "utf8")));
  assert.deepEqual(comparisonRecord.decision, mixed.decision);
  assert.ok(markdown.includes(comparisonRecord.id));
  const mixedProof = ["--record", "comparison.json", "--expected", comparisonRecord.id];
  const verified = JSON.parse(invoke(2, "verify", ...mixedFlags, ...mixedProof));
  assert.equal(verified.applicable, true);
  assert.equal(verified.verdict, "BLOCK");
  const { record } = JSON.parse(invoke(0, "compare", ...flags, "--out", "record.json"));
  assert.equal(record.decision.results[0].attribution, "SOURCE_ASSOCIATED");
  const evidence = JSON.parse(readFileSync("record.json", "utf8"));
  assert.deepEqual(replay(evidence), record);
  assert.match(invoke(2, "replay", "--record", "record.json", "--markdown"), /SOURCE_ASSOCIATED/u);
  const proof = ["--record", "record.json", "--expected", record.id];
  assert.equal(JSON.parse(invoke(0, "verify", ...flags, ...proof)).verdict, "REVIEW");
  const comparison = invoke(
    0,
    "compare",
    ...flags,
    "--candidate-scanner",
    historical,
    "--out",
    "cross.json",
    "--markdown",
  );
  assert.match(comparison, /SOURCE_ASSOCIATED/u);
  const cross = replay(JSON.parse(readFileSync("cross.json", "utf8")));
  assert.equal(cross.inputs.candidate.version, "1.173.0");
  assert.equal(record.inputs.original.version, "1.189.0");
  const prepared = await prepare({
    repository: f.root,
    base: f.base,
    head: f.head,
    policy,
    original,
    candidate,
    scanner,
  });
  const status = verify({ record: evidence, expected: record.id }, prepared.inputs);
  assert.equal(status.applicable, true);
  const previous = f.head;
  writeFileSync(join(f.root, "policy.json"), JSON.stringify({ ...policy, track: ["stable"] }));
  f.git("add", "policy.json");
  f.git("commit", "-qm", "untrusted self approval");
  const changed = flags.map((v) => (v === previous ? f.git("rev-parse", "HEAD") : v));
  assert.equal(JSON.parse(invoke(2, "verify", ...changed, ...proof)).verdict, "REASSESS");
  console.log(
    JSON.stringify({
      cli: true,
      api: true,
      scanner: record.inputs.original.version,
      historical: cross.inputs.candidate.version,
      packagedProvisioning: true,
      agent,
      exits: [0, 1, 2],
      record: record.id,
      example: mixed.id,
      untrustedCandidate: "REASSESS",
      replay: true,
      verified: status.verdict,
    }),
  );
} finally {
  f.dispose();
}
