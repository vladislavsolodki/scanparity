import { z } from "zod";
import { commit, digest, hash, id, relativePath, requireThat, unique } from "./identity.js";

export const scannerVersion = z.enum(["1.173.0", "1.189.0", "1.190.0"]);
const pattern = z.string().min(1).max(8192);
const clause = z.union([
  z.strictObject({ pattern }),
  z.strictObject({ "pattern-inside": pattern }),
  z.strictObject({ "pattern-not": pattern }),
]);
const rule = z
  .strictObject({
    id,
    languages: z.tuple([z.literal("typescript")]),
    severity: z.enum(["INFO", "WARNING", "ERROR"]),
    message: z.string().min(1).max(1024),
    pattern: pattern.optional(),
    patterns: z.array(clause).min(1).max(12).optional(),
  })
  .refine((r) => Boolean(r.pattern) !== Boolean(r.patterns), "One pattern or conjunction required");
export const rulesSchema = z
  .strictObject({ rules: z.array(rule).min(1).max(64) })
  .refine((r) => unique(r.rules.map((x) => x.id)), "Duplicate rule");
export type Rules = z.infer<typeof rulesSchema>;

const review = z.strictObject({ rule: id, review: id, candidate: commit });
const regression = z.strictObject({
  property: id,
  configuration: hash,
  collector: id,
  execution: id,
  evidence: hash,
});
export const policySchema = z
  .strictObject({
    version: z.literal(1),
    repository: id,
    scope: relativePath,
    exclude: z.array(relativePath).max(128),
    scanner: z.literal("semgrep-oss"),
    versions: z.array(scannerVersion).min(1).max(2),
    original: hash,
    candidate: hash,
    required: z.array(id).min(1).max(64),
    track: z.array(id).min(1).max(64),
    migrations: z.array(z.strictObject({ from: id, to: id, review: id })).max(64),
    correspondence: z.array(review.extend({ base: commit, from: hash, to: hash })).max(64),
    exceptions: z.array(review.extend({ expires: z.iso.datetime().optional() })).max(64),
    regression: regression.optional(),
    completeness: z.literal("all-files-and-rules"),
    source: z.literal("committed"),
    budget: z.strictObject({
      executions: z.int().min(0).max(12),
      milliseconds: z.int().min(1).max(300000),
      repeats: z.int().min(1).max(3),
    }),
  })
  .refine((p) => {
    const mapped = p.required.map((r) => mappedRule(p, r));
    return (
      unique(p.required) &&
      unique(p.track) &&
      p.track.every((r) => p.required.includes(r)) &&
      unique(mapped) &&
      unique(p.migrations.map((m) => m.from)) &&
      p.migrations.every((m) => p.required.includes(m.from)) &&
      p.exclude.every((path) => path.startsWith(p.scope + "/")) &&
      unique(p.exclude)
    );
  }, "Inconsistent scope or rule mapping");
export type Policy = z.infer<typeof policySchema>;
export function mappedRule(
  policy: { migrations: { from: string; to: string }[] },
  key: string,
): string {
  return policy.migrations.find((m) => m.from === key)?.to ?? key;
}
export function hasRequiredRules(policy: Policy, ids: string[], side: "original" | "candidate") {
  return policy.required.every((rule) =>
    ids.includes(side === "candidate" ? mappedRule(policy, rule) : rule),
  );
}
export function validateMigrations(policy: Policy, original: string[], candidate: string[]) {
  requireThat(
    policy.migrations.every((m) => !candidate.includes(m.from) && !original.includes(m.to)),
    "Coexisting rule identities",
  );
}
export function parseRules(value: unknown, pin: string): Rules {
  const parsed = rulesSchema.parse(value);
  requireThat(digest(parsed) === pin, "Unapproved rule set");
  return parsed;
}
