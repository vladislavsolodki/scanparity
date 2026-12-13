# CI and investigations

## Trusted GitHub Actions

[Continuity example](../.github/workflows/continuity.yml) is a manually dispatched, read-only job for a public repository. Run it from protected main with an exact reachable candidate commit. The controller checks out the selected base, builds that trusted revision, verifies the scanner wheel checksum, and fetches candidate objects by hexadecimal ID without checking them out. [The comparison script](../scripts/ci.sh) checks the base against HEAD and reads policy and both rule sets from the protected checkout. It writes one exclusive record in runner temporary storage. Artifact retention is 14 days even on a blocked comparison. Never give a candidate job write access to the collector's digest or trusted inputs.

The sample policy deliberately retains open markers. A block is expected for ordinary ScanParity source, which contains no baseline synthetic finding to close. Before adopting the workflow, commit reviewed policy and rules for your application to the protected branch, replace the example paths in the controller, and protect the branch, workflow and reviewers. Restrict which workflow identity may authorize review. A passing job from a fork cannot substitute for that identity. For private repositories use a separately authorized read-only object transfer. The example has no private fetch credential.

The separate [verification](../.github/workflows/verify.yml) and [CodeQL](../.github/workflows/codeql.yml) jobs test changes. They cannot authorize their own closure records. Third-party actions use full commit IDs. The workflows run without private service credentials.

The hosted verification job provisions both engines and rejects skipped tests. It checks the retained CLI results, native comparisons, saved agent proposal and benchmark tables before generating fresh evidence. It also checks the release version in the documentation and exercises a clean npm consumer. The existing-project check needs a separately authorized clone and is omitted from the hosted job. The jobs to require on main are **Package and evidence checks** and **TypeScript security analysis**. The manual **Trusted closure review** example is intentionally separate.

## Optional investigator

Start with a budget-limited record. The collector verifies its independent ID and derives a task containing only an issue code, permitted action and missing cell letters. A trusted provider bridge returns untrusted data. The strict proposal schema permits COLLECT_MISSING and exactly those cells. Extra fields, duplicates, commands, changes in scope, approvals and other actions are rejected.

```ts
import { investigate, type Request, type TrustedArtifact } from "scanparity";

export function resume(request: Request, prior: TrustedArtifact) {
  return investigate(request, prior, async ({ allowed, missing }) => ({
    action: allowed,
    cells: missing,
  }));
}
```

This deterministic proposer exercises the interface without AI. The controller clones the inputs before invoking the bridge, validates the response, checks the current identities against the original obligations, executes eligible missing cells and returns the recomputed record. Each authorized invocation gets the original per-request budget. No autonomous retry loop is provided. A trusted bridge is ordinary application code. Never import code supplied by a model. The response deadline is 90 seconds. Providers must enforce their own process cleanup.

For file exchange, run `scanparity task --record FILE --expected ID` and supply the validated reply to `scanparity investigate` with the comparison flags, `--record FILE --expected ID --proposal REPLY --out NEW_FILE`. The controller never evaluates model text as code.

### Recorded Codex investigation

The [retained CLI run](../evidence/codex.json) records the issue `INCOMPLETE_MATRIX`, permission `COLLECT_MISSING`, missing cells B and C, the exact structured reply, execution counts and decisions. The controller authorized only those two cells. The model requested B and C. Two independent Semgrep processes filled them, two earlier observations were reused and the mixed set stayed blocked. This is a record from the original authorized exercise. It contains no cryptographic attestation from the provider.

[Revalidation](../scripts/check-engines.mjs) obtains fresh A and D, checks that the saved request and pre-investigation decision match, and passes the recorded reply through the real proposal validator. Two new cross-runs complete the matrix. [The resulting record](../evidence/agent-check.json) retains the input evidence, proposal source digest, separate execution IDs and final decision. Run `node scripts/check-engines.mjs --check` with both approved engines to repeat this check without contacting a model. The packaged [example](../examples/investigate.mjs) and unit tests use deterministic proposers.

### Live provider boundary

The optional [Codex demonstration](../scripts/codex.mjs) requires an authenticated CLI, Bubblewrap and explicit authorization to send a synthetic task. It runs in a temporary filesystem with the client's read-only authentication, no project mount and no shell, apps, plugins or web search. The demonstration needs network access and can incur provider charges. Ordinary comparisons and the recorded investigation require no model account.

Treat the bridge as privileged application code. Keep repository credentials, deployment permissions and the protected record store outside its reach. The structured reply can request only the missing observations. It has no command, policy, evidence-writing or publishing capability.
