import { z } from "zod";
import { digest, hash, requireThat } from "./identity.js";
import { evaluate, receiptSchema, type Receipt } from "./closure.js";
import { inputsSchema, matrixSchema, type Inputs, type Matrix } from "./experiment.js";

const limitations = [
  "Detection is conditional on the committed inventory and pinned analysis.",
  "Rule execution per file and remediation are unproven.",
  "Trust requires an independent record digest and a trusted collector.",
];
const form = z.strictObject({
  schema: z.literal("scanparity/1"),
  at: z.iso.datetime(),
  inputs: inputsSchema,
  matrix: matrixSchema,
  receipt: receiptSchema.nullable(),
  decision: z.unknown(),
  limitations: z.array(z.string()).length(3),
  id: hash,
});
export function createRecord(
  inputs: Inputs,
  matrix: Matrix,
  receipt: Receipt | null,
  at = new Date().toISOString(),
) {
  const decision = evaluate(inputs, matrix, receipt, at);
  const body = {
    schema: "scanparity/1" as const,
    at,
    inputs,
    matrix,
    receipt,
    decision,
    limitations,
  };
  return { ...body, id: digest(body) };
}
export type ClosureRecord = ReturnType<typeof createRecord>;
/** Recompute historical conclusions. This alone grants no authority. */
export function replay(value: unknown): ClosureRecord {
  const parsed = form.parse(value);
  const expected = createRecord(parsed.inputs, parsed.matrix, parsed.receipt, parsed.at);
  requireThat(
    parsed.id === expected.id && digest(parsed) === digest(expected),
    "Invalid record integrity or decision",
  );
  return expected;
}
export interface TrustedArtifact {
  record: unknown;
  expected: string;
}
export function trustedRecord(artifact: TrustedArtifact) {
  const record = replay(artifact.record);
  requireThat(hash.parse(artifact.expected) === record.id, "Untrusted evidence digest");
  return record;
}
export function verify(artifact: TrustedArtifact, current: Inputs, now = new Date().toISOString()) {
  return applicability(trustedRecord(artifact), current, now);
}
export function applicability(
  record: ClosureRecord,
  current: Inputs,
  now = new Date().toISOString(),
) {
  const changes = (["base", "head", "original", "candidate", "policy"] as const).filter(
    (k) => digest(record.inputs[k]) !== digest(current[k]),
  );
  if (changes.length) return { applicable: false, changes, verdict: "REASSESS" } as const;
  const decision = evaluate(current, record.matrix, record.receipt, now);
  const applicable =
    digest(decision) === digest(record.decision) && Date.parse(now) >= Date.parse(record.at);
  return {
    applicable,
    changes: applicable ? [] : ["time"],
    verdict: applicable ? decision.verdict : "REASSESS",
  } as const;
}
