// Separate black-box review. No imports from the implementation under test.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, symlinkSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fixture } from "../examples/demo.mjs";

const scanner = process.env.SEMGREP_BIN;
assert(scanner);
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const history = fixture();
const here = history.root;
const base = history.base;
const cli = resolve("dist/cli.js");
const observations = [];
function check(name, code, program, args, extra = {}) {
  const run = spawnSync(program, args, {
    cwd: here,
    encoding: "utf8",
    timeout: 30000,
    maxBuffer: 16000000,
    env: { SEMGREP_BIN: scanner, PATH: process.env.PATH, ...extra },
  });
  assert.equal(run.status, code, name + " " + run.stderr.slice(0, 200));
  observations.push({ name, exit: code });
  return run.stdout;
}
function hash(record) {
  // Deliberately independent implementation over canonical JSON as written to disk.
  return createHash("sha256").update(JSON.stringify(record)).digest("hex");
}
try {
  const folder = join(here, "examples");
  mkdirSync(folder);
  const policy = read("examples/policy.json");
  for (const file of ["original", "candidate"]) {
    writeFileSync(join(folder, file + ".json"), readFileSync("examples/" + file + ".json"));
  }
  const path = join(folder, "policy.json");
  const safe = { ...policy, track: ["source"] };
  writeFileSync(path, JSON.stringify(safe));
  history.git("add", "examples");
  history.git("commit", "-qm", "candidate tries to select its own subject");
  const untrusted = history.git("rev-parse", "HEAD");
  // Only the protected side controls engine and policy. Leave candidate objects in Git.
  history.git("checkout", "-q", "--detach", base);
  symlinkSync(resolve("dist"), join(here, "dist"));
  symlinkSync(resolve("node_modules"), join(here, "node_modules"));
  symlinkSync(resolve("examples"), folder);
  const target = join(here, "review.json");
  check(
    "protected CI blocks candidate self-approval",
    2,
    "/usr/bin/bash",
    [resolve("scripts/ci.sh")],
    { BASE_SHA: base, HEAD_SHA: untrusted, RECORD: target },
  );
  const blocked = read(target);
  assert.equal(blocked.decision.verdict, "BLOCK");
  assert.equal(blocked.inputs.policy.track.length, 6);
  check("reject wrong base", 1, "/usr/bin/bash", [resolve("scripts/ci.sh")], {
    BASE_SHA: untrusted,
    HEAD_SHA: base,
    RECORD: join(here, "other.json"),
  });
  const trusted = join(here, "independent.json");
  writeFileSync(trusted, JSON.stringify(safe));
  const common = [
    "--repo",
    here,
    "--base",
    base,
    "--head",
    history.head,
    "--policy",
    trusted,
    "--original",
    join(folder, "original.json"),
    "--candidate",
    join(folder, "candidate.json"),
    "--scanner",
    scanner,
  ];
  const ok = JSON.parse(
    check("expected positive control", 0, process.execPath, [cli, "compare", ...common]),
  ).record;
  const { id, ...body } = ok;
  assert.equal(hash(body), id);
  const substituted = join(here, "substituted.json");
  body.matrix.B = body.matrix.C;
  writeFileSync(substituted, JSON.stringify({ ...body, id: hash(body) }));
  check("cross-cell substitution", 1, process.execPath, [cli, "replay", "--record", substituted]);
  const forged = { ...ok, at: "2025-01-01T00:00:00.000Z" };
  delete forged.id;
  writeFileSync(substituted, JSON.stringify({ ...forged, id: hash(forged) }));
  check("rehashed evidence without provenance", 1, process.execPath, [
    cli,
    "verify",
    ...common,
    "--record",
    substituted,
    "--expected",
    id,
  ]);
  const symlink = join(here, "indirect.json");
  symlinkSync(trusted, symlink);
  check("symlinked policy", 1, process.execPath, [
    cli,
    "compare",
    ...common.map((v) => (v === trusted ? symlink : v)),
  ]);
  assert(!existsSync(join(here, "other.json")));
  console.log(JSON.stringify({ version: 1, observations }, null, 2));
} finally {
  history.dispose();
}
