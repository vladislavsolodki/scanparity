import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { canonical, digest, requireThat, sha } from "./identity.js";
import { execute, ProcessFailure, temporary } from "./process.js";
import { materialize, type Snapshot } from "./snapshot.js";
import { args, isolated } from "./environment.js";
import type { Adapter, Analysis, Diagnostic, Run } from "./analysis.js";
import { parseReport } from "./report.js";

function reason(error: unknown): Diagnostic {
  if (!(error instanceof ProcessFailure)) throw error;
  if (error.message === "Timeout") return "TIMEOUT";
  if (error.message === "Cancelled") return "CANCELLED";
  return error.message === "Output limit" ? "OUTPUT_LIMIT" : "EXECUTION";
}
export function emptyRun(source: string, environment: string, why: Diagnostic): Run {
  return {
    source,
    environment,
    execution: randomUUID(),
    durationMs: 0,
    scannerMs: 0,
    code: null,
    report: null,
    stderr: null,
    diagnostics: [why],
    status: "UNAVAILABLE",
    rules: [],
    scanned: [],
    skipped: [],
    findings: [],
  };
}
function interpret(
  result: Awaited<ReturnType<typeof execute>>,
  source: Snapshot,
  analysis: Analysis,
  run: Run,
): Run {
  const { stdout, stderr, code } = result;
  const evidence = { ...run, code, report: sha(stdout), stderr: sha(stderr) };
  try {
    const parsed = parseReport(
      JSON.parse(new TextDecoder("utf8", { fatal: true }).decode(stdout)),
      source,
      analysis.identity,
    );
    if (code !== 0) parsed.diagnostics.push("EXECUTION");
    if (stderr.length) parsed.diagnostics.push("SCANNER_ERROR");
    return {
      ...evidence,
      ...parsed,
      status: code === 0 && parsed.diagnostics.length === 0 ? "COMPLETE" : "INCOMPLETE",
    };
  } catch {
    return {
      ...evidence,
      status: "FAILED",
      diagnostics: [code === 0 ? "INVALID_REPORT" : "EXECUTION"],
    };
  }
}
async function scan(
  source: Snapshot,
  analysis: Analysis,
  timeout: number,
  signal?: AbortSignal,
): Promise<Run> {
  requireThat(digest(analysis.rules) === analysis.identity.rules, "Mutable rules");
  const start = performance.now();
  const run = emptyRun(digest(source.identity), digest(analysis.identity), "EXECUTION");
  const outcome = await temporary(async (dir) => {
    const cwd = join(dir, "input");
    await mkdir(cwd);
    await materialize(source, cwd);
    await writeFile(join(cwd, ".semgrepignore"), "");
    await writeFile(join(dir, "rules.json"), canonical(analysis.rules), {
      flag: "wx",
      mode: 0o400,
    });
    const remaining = Math.floor(timeout - (performance.now() - start));
    if (signal?.aborted || remaining <= 0)
      return { ...run, diagnostics: [signal?.aborted ? "CANCELLED" : "TIMEOUT"] } as Run;
    const scanStart = performance.now();
    try {
      const result = await execute(analysis.executable, args, {
        cwd,
        argv0: "osemgrep",
        env: isolated(analysis.executable, dir, analysis.identity.version),
        timeout: remaining,
        signal,
      });
      return interpret(result, source, analysis, {
        ...run,
        scannerMs: Math.round(performance.now() - scanStart),
      });
    } catch (error) {
      return {
        ...run,
        scannerMs: Math.round(performance.now() - scanStart),
        status: "FAILED",
        diagnostics: [reason(error)],
      } as Run;
    }
  });
  return { ...outcome, durationMs: Math.round(performance.now() - start) };
}
export const semgrep: Adapter = { scan };
