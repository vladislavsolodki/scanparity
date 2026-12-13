import { z } from "zod";
import { cells } from "./experiment.js";
import { requireThat, sameSet } from "./identity.js";
import { trustedRecord, type TrustedArtifact } from "./record.js";
import { compare, type Request } from "./compare.js";

export const proposalSchema = z.strictObject({
  action: z.literal("COLLECT_MISSING"),
  cells: z.array(z.enum(cells)).min(1).max(4),
});
export function task(artifact: TrustedArtifact) {
  const { matrix } = trustedRecord(artifact);
  requireThat(
    cells
      .flatMap((k) => matrix[k])
      .every(
        (r) =>
          r.status === "COMPLETE" ||
          (r.status === "UNAVAILABLE" &&
            r.diagnostics.length === 1 &&
            r.diagnostics[0] === "BUDGET"),
      ),
    "Only budget gaps may be delegated",
  );
  const missing = cells.filter((k) =>
    matrix[k].some((r) => r.status === "UNAVAILABLE" && r.diagnostics.includes("BUDGET")),
  );
  requireThat(missing.length > 0, "No budget-limited observation to investigate");
  return { issue: "INCOMPLETE_MATRIX", allowed: "COLLECT_MISSING", missing } as const;
}
export type Proposer = (context: ReturnType<typeof task>) => Promise<unknown>;

export function authorize(context: ReturnType<typeof task>, reply: unknown) {
  const proposal = proposalSchema.parse(reply);
  requireThat(sameSet(context.missing, proposal.cells), "Unauthorized investigation scope");
  return proposal;
}
/** Only the narrow typed context crosses the provider boundary. Never load arbitrary agent code. */
export async function investigate(
  request: Request,
  prior: TrustedArtifact,
  propose: Proposer,
  signal?: AbortSignal,
) {
  const trusted = structuredClone(prior);
  const original = structuredClone(request);
  const context = task(trusted);
  const deadline = AbortSignal.timeout(90000);
  const stop = signal ? AbortSignal.any([deadline, signal]) : deadline;
  stop.throwIfAborted();
  const reply = await Promise.race([
    propose(structuredClone(context)),
    new Promise<never>((_, reject) => {
      stop.addEventListener("abort", () => reject(new Error("Investigation cancelled")), {
        once: true,
      });
    }),
  ]);
  const proposal = authorize(context, reply);
  const result = await compare(original, {
    prior: trusted,
    signal,
    receipt: trustedRecord(trusted).receipt,
  });
  return { ...result, context, proposal };
}
