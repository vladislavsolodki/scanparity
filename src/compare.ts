import { requireThat } from "./identity.js";
import { snapshot } from "./snapshot.js";
import { environment, runtime, ruleIdentity } from "./environment.js";
import { parseRules, policySchema } from "./policy.js";
import { semgrep } from "./semgrep.js";
import { plan, type Options, type Prepared } from "./planner.js";
import { createRecord } from "./record.js";
import { receiptSchema } from "./closure.js";

export interface Request {
  repository: string;
  base: string;
  head: string;
  scanner: string;
  candidateScanner?: string;
  policy: unknown;
  original: unknown;
  candidate: unknown;
}
export async function prepare(request: Request, signal?: AbortSignal): Promise<Prepared> {
  requireThat(
    request.candidateScanner === undefined || request.candidateScanner.length > 0,
    "Empty candidate scanner path",
  );
  const policy = policySchema.parse(request.policy);
  const old = parseRules(request.original, policy.original);
  const next = parseRules(request.candidate, policy.candidate);
  const base = await snapshot(request.repository, request.base, policy, signal);
  const head = await snapshot(request.repository, request.head, policy, signal);
  const original = await environment(request.scanner, old, signal);
  const candidate = request.candidateScanner
    ? await environment(request.candidateScanner, next, signal)
    : {
        ...original,
        rules: next,
        identity: { ...original.identity, ...ruleIdentity(next) },
      };
  return {
    base,
    head,
    original,
    candidate,
    inputs: {
      base: base.identity,
      head: head.identity,
      original: original.identity,
      candidate: candidate.identity,
      policy,
    },
  };
}
export async function compare(request: Request, options: Options & { receipt?: unknown } = {}) {
  const receipt = receiptSchema.nullish().parse(options.receipt) ?? null;
  const prepared = await prepare(request, options.signal);
  const result = await plan(prepared, semgrep, options);
  const { original, candidate } = prepared;
  const originalHash = await runtime(original.executable);
  const candidateHash =
    original.executable === candidate.executable
      ? originalHash
      : await runtime(candidate.executable);
  requireThat(
    originalHash === original.identity.runtime && candidateHash === candidate.identity.runtime,
    "Scanner environment changed",
  );
  options.signal?.throwIfAborted();
  const record = createRecord(prepared.inputs, result.matrix, receipt);
  return {
    record,
    executions: result.executions,
    reused: result.reused,
    elapsedMs: result.elapsedMs,
  };
}
