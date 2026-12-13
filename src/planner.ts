import {
  axis,
  cells,
  stability,
  type Inputs,
  type Cell,
  type Matrix,
  validateInputs,
  validateMatrix,
} from "./experiment.js";
import { digest, requireThat } from "./identity.js";
import type { Adapter, Analysis, Diagnostic, Run } from "./analysis.js";
import type { Snapshot } from "./snapshot.js";
import { hasRequiredRules } from "./policy.js";
import { emptyRun } from "./semgrep.js";
import { trustedRecord, applicability, type TrustedArtifact } from "./record.js";

export interface Prepared {
  inputs: Inputs;
  base: Snapshot;
  head: Snapshot;
  original: Analysis;
  candidate: Analysis;
}
export interface Options {
  signal?: AbortSignal;
  prior?: TrustedArtifact;
  full?: boolean;
}
function reusable(inputs: Inputs, prior?: TrustedArtifact) {
  if (!prior) return;
  const record = trustedRecord(prior);
  requireThat(applicability(record, inputs).applicable, "Previous evidence is stale");
  const runs = cells.flatMap((k) => record.matrix[k]);
  requireThat(
    stability(record.matrix) === "CONSISTENT" &&
      runs.every((x) => x.status === "COMPLETE" || x.status === "UNAVAILABLE"),
    "Cannot retry conflicting or failed evidence",
  );
  return record.matrix;
}
function unavailable(
  inputs: Inputs,
  cell: Cell,
  remaining: number,
  executions: number,
  signal?: AbortSignal,
): Diagnostic | undefined {
  if (signal?.aborted) return "CANCELLED";
  if (remaining <= 0 || executions >= inputs.policy.budget.executions) return "BUDGET";
  const { analysis } = axis(cell);
  if (!hasRequiredRules(inputs.policy, inputs[analysis].ids, analysis)) return "INCOMPATIBLE";
  return undefined;
}

/** Serial by design. A and D may already be available when cross-runs are needed. */
export async function plan(prepared: Prepared, adapter: Adapter, options: Options = {}) {
  const { inputs } = prepared;
  validateInputs(inputs);
  const previous = reusable(inputs, options.prior);
  const cache = new Map<string, Run>();
  const matrix: Matrix = { A: [], B: [], C: [], D: [] };
  const started = performance.now();
  const { milliseconds, repeats } = inputs.policy.budget;
  let executions = 0,
    reused = 0;
  async function attempt(cell: Cell, index: number) {
    const { source, analysis } = axis(cell);
    const s = digest(inputs[source]),
      a = digest(inputs[analysis]);
    const key = s + a + index;
    const cached = cache.get(key) ?? previous?.[cell][index];
    if (!options.full && cached?.status === "COMPLETE" && !options.signal?.aborted) {
      reused++;
      cache.set(key, cached);
      return cached;
    }
    const remaining = Math.floor(milliseconds - (performance.now() - started));
    const why = unavailable(inputs, cell, remaining, executions, options.signal);
    if (why) return emptyRun(s, a, why);
    executions++;
    const run = await adapter.scan(prepared[source], prepared[analysis], remaining, options.signal);
    cache.set(key, run);
    return run;
  }
  // fromAsync awaits each result before the next attempt consults the cache and budget.
  await Array.fromAsync(["A", "D", "B", "C"] as const, async (cell) => {
    matrix[cell] = await Array.fromAsync({ length: repeats }, (_, index) => attempt(cell, index));
  });
  validateMatrix(inputs, matrix);
  return { matrix, executions, reused, elapsedMs: Math.round(performance.now() - started) };
}
