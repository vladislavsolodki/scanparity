// Optional comparison with an explicitly provided standard CLI of the historical version.
// Never used by ScanParity or by npm installation.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fixture } from "../examples/demo.mjs";
import { environment } from "../dist/environment.js";
import { semgrep } from "../dist/semgrep.js";
import { snapshot, materialize } from "../dist/snapshot.js";
import { parseReport } from "../dist/report.js";
import { canonical, digest } from "../dist/index.js";

const path = process.env.SEMGREP_STANDARD;
assert(
  path && process.env.SEMGREP_HISTORICAL,
  "Provide approved 1.173.0 launcher and native executable",
);
const read = (name) => JSON.parse(readFileSync("examples/" + name + ".json", "utf8"));
const history = fixture();
const version = "1.173.0";
async function observe(revision, config) {
  const rules = read(config);
  const source = await snapshot(history.root, revision, read("policy"));
  const engine = await environment(process.env.SEMGREP_HISTORICAL, rules);
  assert.equal(engine.identity.version, version);
  const native = await semgrep.scan(source, engine, 20000);
  assert.equal(native.status, "COMPLETE");
  const root = mkdtempSync(join(tmpdir(), "scanparity-parity-"));
  try {
    const cwd = join(root, "input");
    mkdirSync(cwd);
    await materialize(source, cwd);
    writeFileSync(join(cwd, ".semgrepignore"), "");
    writeFileSync(join(root, "rules.json"), canonical(rules));
    const result = spawnSync(
      path,
      engine.identity.arguments.filter((x) => x !== "--experimental"),
      {
        cwd,
        encoding: "utf8",
        timeout: 30000,
        maxBuffer: 4000000,
        env: {
          PATH: dirname(realpathSync(path)) + ":/usr/bin",
          HOME: root,
          TMPDIR: root,
          LANG: "C.UTF-8",
          PYTHONNOUSERSITE: "1",
          PYTHONDONTWRITEBYTECODE: "1",
          SEMGREP_SEND_METRICS: "off",
          SEMGREP_ENABLE_VERSION_CHECK: "0",
        },
      },
    );
    assert.equal(result.status, 0);
    const report = parseReport(JSON.parse(result.stdout), source, engine.identity);
    for (const field of ["findings", "scanned", "skipped", "rules", "diagnostics"])
      assert.deepEqual(report[field], native[field]);
    return {
      findings: report.findings.length,
      scanned: report.scanned,
      rules: report.rules,
      diagnostics: report.diagnostics,
      normalizedDigest: digest(report),
      equal: true,
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
try {
  const observations = {
    A: await observe(history.base, "original"),
    B: await observe(history.base, "candidate"),
    C: await observe(history.head, "original"),
    D: await observe(history.head, "candidate"),
  };
  writeFileSync(
    "evidence/launcher.json",
    JSON.stringify({ version, observations }, null, 2) + "\n",
  );
} finally {
  history.dispose();
}
