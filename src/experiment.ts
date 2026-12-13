import { z } from "zod";
import { environmentSchema, runSchema, type Run } from "./analysis.js";
import { sourceSchema } from "./snapshot.js";
import { policySchema, validateMigrations } from "./policy.js";
import { digest, requireThat, sameSet, sha, unique } from "./identity.js";

export const cells = ["A", "B", "C", "D"] as const;
export type Cell = (typeof cells)[number];
export const inputsSchema = z.strictObject({
  base: sourceSchema,
  head: sourceSchema,
  original: environmentSchema,
  candidate: environmentSchema,
  policy: policySchema,
});
export type Inputs = z.infer<typeof inputsSchema>;
export const matrixSchema = z.record(z.enum(cells), z.array(runSchema).min(1).max(3));
export type Matrix = z.infer<typeof matrixSchema>;
export function axis(cell: Cell) {
  return {
    source: cell === "A" || cell === "B" ? "base" : "head",
    analysis: cell === "A" || cell === "C" ? "original" : "candidate",
  } as const;
}

export function validateInputs(data: Inputs) {
  const { policy } = data;
  requireThat(
    [data.original, data.candidate].every((env) => policy.versions.includes(env.version)),
    "Scanner version outside policy",
  );
  validateMigrations(policy, data.original.ids, data.candidate.ids);
  for (const source of [data.base, data.head]) {
    requireThat(
      source.repository === policy.repository && digest(source.files) === source.fingerprint,
      "Wrong source identity",
    );
    requireThat(
      unique(source.files.map((f) => f.path)) &&
        source.files.every(
          (f) =>
            f.path.startsWith(policy.scope + "/") &&
            f.path.endsWith(".ts") &&
            !policy.exclude.includes(f.path),
        ),
      "Invalid source inventory",
    );
  }
  requireThat(
    data.original.rules === policy.original && data.candidate.rules === policy.candidate,
    "Rule identity mismatch",
  );
}
export function applicable(run: Run, inputs: Inputs, cell: Cell) {
  const { source, analysis } = axis(cell);
  return run.source === digest(inputs[source]) && run.environment === digest(inputs[analysis]);
}

function validateAttempt(run: Run, inputs: Inputs, key: Cell) {
  requireThat(applicable(run, inputs, key), "Evidence substitution");
  if (run.status !== "COMPLETE") {
    requireThat(run.diagnostics.length > 0, "Unknown failure");
    return;
  }
  const { source, analysis } = axis(key);
  const files = inputs[source].files;
  requireThat(
    run.code === 0 &&
      run.report &&
      run.report !== sha("") &&
      run.stderr === sha("") &&
      !run.diagnostics.length &&
      !run.skipped.length,
    "Unsupported success",
  );
  requireThat(
    sameSet(
      run.scanned,
      files.map((f) => f.path),
    ) && sameSet(run.rules, inputs[analysis].ids),
    "Incomplete analysis",
  );
  for (const finding of run.findings) {
    const file = files.find((f) => f.path === finding.path);
    requireThat(
      file &&
        finding.end.offset <= file.bytes &&
        finding.start.offset < finding.end.offset &&
        run.rules.includes(finding.rule) &&
        !finding.suppressed,
      "Invalid finding",
    );
  }
}
export function validateMatrix(inputs: Inputs, matrix: Matrix) {
  validateInputs(inputs);
  const known = new Map<string, string>();
  for (const key of cells) {
    const attempts = matrix[key];
    requireThat(
      attempts.length === inputs.policy.budget.repeats &&
        unique(attempts.map((run) => run.execution)),
      "Missing independent repetition",
    );
    for (const run of attempts) {
      validateAttempt(run, inputs, key);
      const hash = digest(run);
      requireThat(
        !known.has(run.execution) || known.get(run.execution) === hash,
        "Conflicting execution",
      );
      known.set(run.execution, hash);
    }
  }
}

export function stability(matrix: Matrix) {
  const known = new Map<string, string>();
  for (const run of cells.flatMap((k) => matrix[k])) {
    if (run.status === "UNAVAILABLE") continue;
    const key = run.source + run.environment;
    const signature = digest([
      run.status,
      run.diagnostics,
      run.rules,
      run.scanned,
      run.skipped,
      run.findings,
    ]);
    if (known.has(key) && known.get(key) !== signature) return "UNSTABLE";
    known.set(key, signature);
  }
  return "CONSISTENT";
}
