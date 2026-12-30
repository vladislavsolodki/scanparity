import { readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { policySchema, parseRules } from "../src/policy.js";
import { digest, sha } from "../src/identity.js";
import type { Source } from "../src/snapshot.js";
import type { Inputs, Matrix } from "../src/experiment.js";
import { emptyRun } from "../src/semgrep.js";
import { args, environment } from "../src/environment.js";
import type { Environment, Finding, Run } from "../src/analysis.js";
export const scanner = process.env.SEMGREP_BIN ?? join(homedir(), ".local/bin/semgrep");
export const example = (name: string) =>
  JSON.parse(readFileSync("examples/" + name + ".json", "utf8"));
export const policy = policySchema.parse(example("policy"));
export const rules = parseRules(example("original"), policy.original);

export async function policyForScanner() {
  const { identity } = await environment(scanner, rules);
  return { ...structuredClone(policy), versions: [identity.version] };
}

export function source(path = "src/a.ts", body = "source()", revision = "a"): Source {
  const files = [
    {
      path,
      hash: sha(body),
      mode: "100644" as const,
      oid: "c".repeat(40),
      bytes: Buffer.byteLength(body),
    },
  ];
  return {
    repository: policy.repository,
    files,
    commit: revision.repeat(40),
    excluded: [],
    fingerprint: digest(files),
  };
}
export function inputs(): Inputs {
  const original: Environment = {
    adapter: "semgrep-oss/1",
    language: "typescript",
    rules: policy.original,
    version: "1.173.0",
    runtime: sha("runtime"),
    arguments: args,
    ids: [...policy.required],
    metadata: rules.rules.map((r) => ({ id: r.id, severity: r.severity, content: digest(r) })),
    ignore: "none",
    network: "local-rules-no-metrics",
  };
  return {
    base: source(),
    head: source("src/a.ts", "stable()", "b"),
    original,
    candidate: { ...original, ids: [...original.ids], rules: policy.candidate },
    policy: structuredClone({ ...policy, track: ["source"] }),
  };
}
export function finding(): Finding {
  return {
    rule: "source",
    path: "src/a.ts",
    anchor: sha("source()"),
    native: null,
    start: { line: 1, col: 1, offset: 0 },
    end: { line: 1, col: 9, offset: 8 },
    suppressed: false,
  };
}
export function run(snapshot: Source, env: Environment, present: boolean): Run {
  return {
    ...emptyRun(digest(snapshot), digest(env), "EXECUTION"),
    status: "COMPLETE",
    code: 0,
    report: sha("unit"),
    stderr: sha(""),
    scanned: snapshot.files.map((f) => f.path),
    rules: env.ids,
    diagnostics: [],
    findings: present ? [finding()] : [],
  };
}
export function matrix(data: Inputs, bits = "1100"): Matrix {
  return {
    A: [run(data.base, data.original, bits.startsWith("1"))],
    B: [run(data.base, data.candidate, bits[1] === "1")],
    C: [run(data.head, data.original, bits[2] === "1")],
    D: [run(data.head, data.candidate, bits[3] === "1")],
  };
}
export const at = "2026-01-01T00:00:00.000Z";
