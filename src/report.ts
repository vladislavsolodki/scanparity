import { z } from "zod";
import { position, type Diagnostic, type Finding, type Environment } from "./analysis.js";
import { lexical, count, digest, id, relativePath, requireThat, sameSet, sha } from "./identity.js";
import type { Snapshot } from "./snapshot.js";

const rawFinding = z.object({
  check_id: id,
  path: relativePath,
  start: position,
  end: position,
  extra: z.object({
    engine_kind: z.literal("OSS"),
    fingerprint: z.string().max(1024),
    is_ignored: z.boolean().optional(),
    severity: z.string(),
    message: z.string(),
  }),
});
const report = z.object({
  version: z.string(),
  engine_requested: z.literal("OSS"),
  paths: z.object({
    scanned: z.array(relativePath).max(256),
    skipped: z
      .array(z.object({ path: relativePath }))
      .max(256)
      .optional(),
  }),
  results: z.array(rawFinding).max(2000),
  errors: z
    .array(
      z.object({
        type: z.union([
          z.string(),
          z.tuple([z.string(), z.unknown()]).transform((pair) => pair[0]),
        ]),
      }),
    )
    .max(512),
  skipped_rules: z.array(z.unknown()),
  time: z.object({
    rules: z.array(id).max(64),
    targets: z.array(z.object({ path: relativePath, num_bytes: count })).max(256),
    fixpoint_timeouts: z.array(z.unknown()),
  }),
});

// Bound memory independently of the number of matches on a long file.
function lineOffsets(bytes: Buffer) {
  const starts = new Uint32Array(bytes.length + 1);
  let lines = 1;
  for (let i = 0; i < bytes.length; i++) if (bytes[i] === 10) starts[lines++] = i + 1;
  return starts.subarray(0, lines);
}
function checkPosition(bytes: Buffer, starts: Uint32Array, point: Finding["start"]) {
  const lineStart = starts[point.line - 1];
  const end = starts[point.line] ?? bytes.length + 1;
  requireThat(
    lineStart !== undefined && point.offset === lineStart + point.col - 1 && point.offset < end,
    "Invalid report position",
  );
}
function normalize(
  result: z.infer<typeof rawFinding>,
  source: Snapshot,
  env: Environment,
  positions: Map<string, Uint32Array>,
): Finding {
  const { path, start, end, extra, check_id: rule } = result;
  const blob = source.blobs.get(path);
  requireThat(
    blob &&
      env.metadata.some((m) => m.id === rule && m.severity === extra.severity) &&
      end.offset > start.offset,
    "Unknown finding or range",
  );
  const starts = positions.get(path) ?? lineOffsets(blob);
  positions.set(path, starts);
  checkPosition(blob, starts, start);
  checkPosition(blob, starts, end);
  const anchor = sha(blob.subarray(start.offset, end.offset));
  const native = extra.fingerprint === "requires login" ? null : sha(extra.fingerprint);
  return { rule, path, start, end, anchor, native, suppressed: extra.is_ignored === true };
}
function classify(error: { type: string }): Diagnostic {
  if (/timeout/iu.test(error.type)) return "TIMEOUT";
  return /pars(?:e|ing)|syntax/iu.test(error.type) ? "PARSE_ERROR" : "SCANNER_ERROR";
}
export function parseReport(data: unknown, source: Snapshot, env: Environment) {
  const raw = report.parse(data);
  requireThat(raw.version === env.version, "Unexpected scanner version");
  const rules = raw.time.rules;
  const scanned = raw.paths.scanned;
  const skipped = raw.paths.skipped?.map((s) => s.path) ?? [];
  const diagnostics = new Set<Diagnostic>(raw.errors.map(classify));
  const inventory = source.identity.files.map((f) => f.path);
  const targets = raw.time.targets;
  if (
    !sameSet(scanned, inventory) ||
    skipped.length ||
    !sameSet(
      targets.map((t) => t.path),
      inventory,
    ) ||
    targets.some((t) => source.blobs.get(t.path)?.length !== t.num_bytes)
  )
    diagnostics.add("SCOPE");
  if (raw.skipped_rules.length || !sameSet(rules, env.ids)) diagnostics.add("RULES");
  if (raw.time.fixpoint_timeouts.length) diagnostics.add("TIMEOUT");
  const positions = new Map<string, Uint32Array>();
  const findings = raw.results
    .map((r) => normalize(r, source, env, positions))
    .sort((a, b) => digest(a).localeCompare(digest(b)));
  if (findings.some((f) => f.suppressed)) diagnostics.add("SUPPRESSED");
  return {
    scanned: scanned.toSorted(lexical),
    skipped: skipped.toSorted(lexical),
    rules: rules.toSorted(lexical),
    diagnostics: [...diagnostics].sort(lexical),
    findings,
  };
}
