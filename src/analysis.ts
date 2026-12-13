import { z } from "zod";
import { count, hash, id, relativePath } from "./identity.js";
import type { Snapshot } from "./snapshot.js";
import { scannerVersion, type Rules } from "./policy.js";

export const environmentSchema = z.strictObject({
  adapter: z.literal("semgrep-oss/1"),
  version: scannerVersion,
  runtime: hash,
  rules: hash,
  ids: z.array(id).min(1).max(64),
  metadata: z
    .array(z.strictObject({ id, severity: z.enum(["INFO", "WARNING", "ERROR"]), content: hash }))
    .min(1)
    .max(64),
  arguments: z.array(z.string().max(120)).max(32),
  language: z.literal("typescript"),
  ignore: z.literal("none"),
  network: z.literal("local-rules-no-metrics"),
});
export type Environment = z.infer<typeof environmentSchema>;
export const position = z.strictObject({
  line: count.positive(),
  col: count.positive(),
  offset: count,
});
export const findingSchema = z.strictObject({
  rule: id,
  path: relativePath,
  start: position,
  end: position,
  anchor: hash,
  native: hash.nullable(),
  suppressed: z.boolean(),
});
export type Finding = z.infer<typeof findingSchema>;

export const status = z.enum(["COMPLETE", "INCOMPLETE", "FAILED", "UNAVAILABLE"]);
export const diagnostic = z.enum([
  "CANCELLED",
  "TIMEOUT",
  "OUTPUT_LIMIT",
  "EXECUTION",
  "INVALID_REPORT",
  "PARSE_ERROR",
  "SCANNER_ERROR",
  "SCOPE",
  "RULES",
  "BUDGET",
  "INCOMPATIBLE",
  "SUPPRESSED",
]);
export const runSchema = z.strictObject({
  execution: z.uuid(),
  source: hash,
  environment: hash,
  status,
  code: z.int().nullable(),
  durationMs: count,
  scannerMs: count,
  report: hash.nullable(),
  stderr: hash.nullable(),
  scanned: z.array(relativePath).max(256),
  skipped: z.array(relativePath).max(256),
  rules: z.array(id).max(64),
  diagnostics: z.array(diagnostic).max(16),
  findings: z.array(findingSchema).max(2000),
});
export type Run = z.infer<typeof runSchema>;
export type Diagnostic = z.infer<typeof diagnostic>;
export interface Analysis {
  identity: Environment;
  rules: Rules;
  executable: string;
}
export interface Adapter {
  scan(source: Snapshot, analysis: Analysis, timeout: number, signal?: AbortSignal): Promise<Run>;
}
