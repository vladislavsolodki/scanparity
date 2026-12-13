import { z } from "zod";
import { commit, digest, hash, id, sameSet } from "./identity.js";
import { lineage } from "./attribution.js";
import { cells, stability, validateMatrix, type Inputs, type Matrix } from "./experiment.js";
import { hasRequiredRules } from "./policy.js";

export const receiptSchema = z.strictObject({
  version: z.literal(1),
  policy: hash,
  property: id,
  configuration: hash,
  collector: id,
  execution: id,
  repository: id,
  commit,
  fingerprint: hash,
  rules: z.array(id).min(1).max(64),
  complete: z.boolean(),
  result: z.enum(["PASS", "FAIL", "UNKNOWN"]),
});
export type Receipt = z.infer<typeof receiptSchema>;
export type Recommendation =
  | "KEEP_OPEN"
  | "REMEDIATION_NOT_ESTABLISHED"
  | "DETECTION_CHANGE_REVIEW_REQUIRED"
  | "IDENTITY_REVIEW_REQUIRED"
  | "INSUFFICIENT_EVIDENCE"
  | "ELIGIBLE_FOR_CLOSURE_REVIEW"
  | "REVIEWED_EXCEPTION";

/** The expected digest must come from an independent, protected collector. */
function regression(inputs: Inputs, receipt: Receipt | null) {
  const { head, policy } = inputs;
  const trusted = policy.regression;
  if (!trusted) return "NOT_REQUIRED";
  if (!receipt) return "MISSING";
  const applicable =
    digest(receipt) === trusted.evidence &&
    receipt.policy === digest({ ...policy, regression: { ...trusted, evidence: null } }) &&
    receipt.property === trusted.property &&
    receipt.configuration === trusted.configuration &&
    receipt.execution === trusted.execution &&
    receipt.collector === trusted.collector &&
    receipt.repository === policy.repository &&
    receipt.commit === head.commit &&
    receipt.fingerprint === head.fingerprint &&
    sameSet(receipt.rules, policy.track);
  if (!applicable) return "INAPPLICABLE";
  return receipt.complete && receipt.result === "PASS" ? "VERIFIED" : "UNSATISFIED";
}
function recommend(
  item: ReturnType<typeof lineage>,
  complete: boolean,
  exception: boolean,
  verified: boolean,
): Recommendation {
  if (item.attribution === "IDENTITY_CHANGED") return "IDENTITY_REVIEW_REQUIRED";
  if (!complete || item.missing.length || item.attribution === "UNSTABLE")
    return "INSUFFICIENT_EVIDENCE";
  if (exception && verified) return "REVIEWED_EXCEPTION";
  if (item.observations[3] === "PRESENT") return "KEEP_OPEN";
  if (item.observations[0] !== "PRESENT") return "REMEDIATION_NOT_ESTABLISHED";
  if (item.attribution !== "SOURCE_ASSOCIATED") return "DETECTION_CHANGE_REVIEW_REQUIRED";
  return verified ? "ELIGIBLE_FOR_CLOSURE_REVIEW" : "REMEDIATION_NOT_ESTABLISHED";
}
export function evaluate(inputs: Inputs, matrix: Matrix, receipt: Receipt | null, at: string) {
  validateMatrix(inputs, matrix);
  const consistent = stability(matrix);
  const proof = regression(inputs, receipt);
  const complete =
    hasRequiredRules(inputs.policy, inputs.original.ids, "original") &&
    hasRequiredRules(inputs.policy, inputs.candidate.ids, "candidate") &&
    cells.every((k) => matrix[k].every((r) => r.status === "COMPLETE"));
  const results = inputs.policy.track.map((rule) => {
    const item = lineage(inputs, matrix, rule, consistent === "UNSTABLE");
    const exception = inputs.policy.exceptions.find(
      (e) =>
        e.rule === rule &&
        e.candidate === inputs.head.commit &&
        (!e.expires || Date.parse(e.expires) > Date.parse(at)),
    );
    const recommendation = recommend(
      item,
      complete,
      !!exception,
      proof === "VERIFIED" || proof === "NOT_REQUIRED",
    );
    return { ...item, recommendation, exception: exception?.review ?? null };
  });
  const accepted = results.every(
    (r) =>
      r.recommendation === "ELIGIBLE_FOR_CLOSURE_REVIEW" ||
      r.recommendation === "REVIEWED_EXCEPTION",
  );
  return {
    complete,
    stability: consistent,
    regression: proof,
    results,
    verdict: accepted ? "REVIEW" : "BLOCK",
    humanReview: "PENDING",
  } as const;
}
