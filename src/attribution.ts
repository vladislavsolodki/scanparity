import { axis, cells, type Cell, type Inputs, type Matrix } from "./experiment.js";
import type { Finding } from "./analysis.js";
import { mappedRule } from "./policy.js";
import { renamed } from "./snapshot.js";
import { digest } from "./identity.js";

export type Observation =
  | "PRESENT"
  | "NOT_REPORTED"
  | "OUT_OF_SCOPE"
  | "RULE_UNAVAILABLE"
  | "SUPPRESSED"
  | "UNKNOWN"
  | "EXECUTION_ERROR";
export type Match = "EXACT" | "SUPPORTED_EQUIVALENCE" | "AMBIGUOUS" | "UNMATCHED" | "INCOMPATIBLE";
export type Attribution =
  | "UNCHANGED"
  | "SOURCE_ASSOCIATED"
  | "ANALYSIS_ASSOCIATED"
  | "JOINT_INTERACTION"
  | "MULTIPLE_EXPLANATIONS"
  | "SCOPE_CHANGED"
  | "IDENTITY_CHANGED"
  | "UNSTABLE"
  | "INCONCLUSIVE";

export function attribute(
  values: readonly Observation[],
  unstable = false,
  conflict = false,
): Attribution {
  if (unstable) return "UNSTABLE";
  if (conflict) return "IDENTITY_CHANGED";
  if (values.includes("OUT_OF_SCOPE")) return "SCOPE_CHANGED";
  if (values.length !== 4 || values.some((v) => v !== "PRESENT" && v !== "NOT_REPORTED"))
    return "INCONCLUSIVE";
  const [a, b, c, d] = values;
  if (a === b && c === d) return a === d ? "UNCHANGED" : "SOURCE_ASSOCIATED";
  if (a === c && b === d) return "ANALYSIS_ASSOCIATED";
  if (a !== d && b === d && c === d) return "MULTIPLE_EXPLANATIONS";
  return "JOINT_INTERACTION";
}

interface Point {
  state: Observation;
  findings: Finding[];
}
function point(inputs: Inputs, matrix: Matrix, key: Cell, rule: string): Point {
  const { analysis } = axis(key);
  const target = analysis === "candidate" ? mappedRule(inputs.policy, rule) : rule;
  const attempts = matrix[key];
  const findings = attempts[0]!.findings.filter((f) => f.rule === target);
  const issues = new Set(attempts.flatMap((a) => a.diagnostics));
  function observed(): Observation {
    if (!inputs[analysis].ids.includes(target) || issues.has("RULES")) return "RULE_UNAVAILABLE";
    if (findings.some((f) => f.suppressed)) return "SUPPRESSED";
    if (issues.has("SCOPE")) return "OUT_OF_SCOPE";
    if (attempts.some((r) => r.status === "FAILED" || r.diagnostics.includes("EXECUTION")))
      return "EXECUTION_ERROR";
    if (attempts.some((r) => r.status !== "COMPLETE")) return "UNKNOWN";
    return findings.length ? "PRESENT" : "NOT_REPORTED";
  }
  return { state: observed(), findings };
}

function match(
  inputs: Inputs,
  rule: string,
  first: Finding,
  other: Finding,
  expected: string | undefined,
): Match {
  if (digest(first) === digest(other)) return "EXACT";
  const reviewed = inputs.policy.correspondence.some(
    (m) =>
      m.rule === rule &&
      m.base === inputs.base.commit &&
      m.candidate === inputs.head.commit &&
      m.from === digest(first) &&
      m.to === digest(other),
  );
  if (reviewed) return "SUPPORTED_EQUIVALENCE";
  const agrees = !first.native || !other.native || first.native === other.native;
  if (other.path === expected && first.anchor === other.anchor && agrees)
    return "SUPPORTED_EQUIVALENCE";
  return "INCOMPATIBLE";
}
function correspond(inputs: Inputs, rule: string, points: Point[]): Match[] {
  // A non-unique observation cannot anchor the other cells, even after review.
  if (points.some((p) => p.findings.length > 1)) {
    return points.map((p) => (p.findings.length ? "AMBIGUOUS" : "UNMATCHED"));
  }
  const index = points.findIndex((p) => p.findings.length);
  const reference = points[index]?.findings[0];
  return points.map((point, i) => {
    if (!reference) return "UNMATCHED";
    const path =
      index < 2 && i >= 2 ? renamed(reference.path, inputs.base, inputs.head) : reference.path;
    const found = point.findings[0];
    if (found) return match(inputs, rule, reference, found, path);
    if (path === undefined && point.state === "NOT_REPORTED") point.state = "OUT_OF_SCOPE";
    return "UNMATCHED";
  });
}
export function lineage(inputs: Inputs, matrix: Matrix, rule: string, unstable: boolean) {
  const points = cells.map((k) => point(inputs, matrix, k, rule));
  const matches = correspond(inputs, rule, points);
  const observations = points.map((p) => p.state);
  const conflict = matches.some((m) => m === "AMBIGUOUS" || m === "INCOMPATIBLE");
  const attribution = attribute(observations, unstable, conflict);
  const missing = cells.filter((_, i) => !["PRESENT", "NOT_REPORTED"].includes(observations[i]!));
  const alternatives =
    attribution === "MULTIPLE_EXPLANATIONS" ? ["source alone", "analysis alone"] : [];
  return {
    rule,
    observations,
    matches,
    attribution,
    missing,
    alternatives,
    findings: points.map((p) => p.findings.map(digest)),
  };
}
