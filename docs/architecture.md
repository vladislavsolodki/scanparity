# Architecture and observations

The ESM package has one runtime dependency, Zod. The command layer and public API prepare two source and two analysis identities. The planner requests observations through an adapter. Attribution and closure are deterministic functions of the supplied evidence and evaluation instant. They never start a scanner. The record layer re-derives decisions on replay.

```mermaid
flowchart LR
  P[Trusted policy] --> I[Bound inputs]
  G[Git objects] --> I
  E[Native engine and local rules] --> I
  I --> M[Bounded planner]
  M --> S[Semgrep OSS]
  S --> V[Validated observations]
  V --> C[Correspondence and attribution]
  C --> D[Review policy]
  R[Independent receipt] --> D
  D --> F[Portable record]
  F --> M
```

## Source identity

A trusted operator associates a logical repository ID with an authorized local Git root. Full lowercase 40- or 64-digit commit IDs are required. The collector reads committed trees and unfiltered blobs with Git plumbing. It disables replacement objects, hooks, prompts, optional locks and transport, and ignores global and system configuration. No checkout, filters, build or dependency installation occurs. The Git administrative directory and host are trusted. A fresh ordinary clone is the supported input. Linked worktrees, bare repositories and partially available objects are unsupported.

Symlinks and gitlinks fail inventory. Nested repository contents are never traversed. Use one explicit directory of ordinary UTF-8 `.ts` files. Paths in scope use ASCII alphanumeric-leading segments with dots, underscores or hyphens, at most 120 characters per segment and 240 in total. Other source types in that directory require independent exact exclusions. Reject NUL, LFS pointers, empty files, missing scope and oversized inventory. Limits are 256 files, 1 MB per file and 8 MB total. Tree and blob subprocess output is limited to 10 MB per call. Changes in the working tree are immaterial.

Each file contributes its path, mode, size, Git object ID and SHA-256. Hash the ordered inventory separately from the commit. Exact-content renames require a unique old and new identical blob and a newly occupied destination path. A path that vanishes without that proof loses observed scope. A copied or ambiguously moved match needs review. The snapshot is captured in memory and hashed again during exclusive temporary materialization.

## Analysis identity

Pass an explicit native executable or isolated pip launcher path. ScanParity selects the wheel's native semgrep-core and invokes the OSS CLI via argv[0] osemgrep and the upstream experimental native mode. The tested Linux x86-64 manylinux builds are 1.189.0 and historical 1.173.0. Other packages and binaries fail preflight. Compare different engines with `--candidate-scanner` or `candidateScanner`. Otherwise the candidate uses the original engine. Version, adapter, executable and 26 bundled library digests, normalized rule contents, IDs, severities, arguments, language, ignore and telemetry policies are bound. The digest manifest is checked against approved releases before launch and rechecked after collection. The isolated path has no application credentials. Base OS, glibc, system utilities, the scanner distribution directory and temporary parent remain trusted.

Rules use a small JSON subset of Semgrep. Each requires a unique id, one TypeScript language, INFO, WARNING or ERROR severity, a message and either a pattern or a conjunction of pattern, pattern-inside and pattern-not clauses. Up to 64 rules, 12 clauses per rule and 8192 characters per pattern are supported. Rule paths, registry references, dynamic configuration and build-dependent analyzers are outside this model.

Only materialized source files enter a new mode-restricted scan workspace. A local configuration sits outside the scan root. Disable Git ignores, inline ignore processing, rule ID rewriting, version checks and metrics. The child uses one job, a five-second rule timeout, a 768 MB engine memory setting, 4 MB combined output limit and a shared planner deadline. Abort terminates the child process group. Cleanup runs on success and failure. These controls do not replace external process isolation.

The [setup guide](setup.md) lists the wheel and manifest hashes. Validate the real executable path, require a direct library directory and reject loader path separators and variable expansion. Both builds depend on the packaged libraries and the host's glibc and dynamic loader. The host controls those system components.

[Launcher comparison](../evidence/launcher.json) used a separately installed standard 1.173.0 CLI on the same local rules and isolated inputs, omitting the native experimental switch. Findings in A, B, C and D numbered 6, 4, 4 and 2. Normalized findings, paths, rule IDs, skipped paths and diagnostics matched. This exercise cannot establish parity for the current Python launcher, arbitrary rules or diagnostics outside these cases. No launcher is required at runtime.

## Capability matrix

| Evidence    | What the adapter accepts                                                                         | Limit                                                                                |
| ----------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Engine      | Pinned native manifest, reported version and OSS engine                                          | System dependencies are trusted                                                      |
| Coverage    | Exact unique paths, timed targets and byte counts versus independent inventory                   | No proof of every program path                                                       |
| Rules       | Pinned content, IDs in timing data and no skipped rules                                          | Prefilters exist. Per-rule execution on every file is unproven                       |
| Findings    | Verified offsets, line and column, rule identity, severity and content anchor                    | Native fingerprint may require login. That placeholder is ignored                    |
| Diagnostics | Error types, partial parsing, timeouts, missing scope, skips, nonzero exits and malformed output | Raw messages and source lines are withheld. Unknown diagnostics fail closed          |
| Suppression | An explicit ignored result can be represented as SUPPRESSED                                      | Inline ignore processing is disabled. No inference of previously suppressed findings |
| Silence     | NOT_REPORTED only for a complete in-scope observation                                            | No guarantee of security, reachability or remediation                                |

A zero exit without these checks has no authority. A missing required rule makes the corresponding environments incompatible. Observation states distinguish PRESENT, NOT_REPORTED, OUT_OF_SCOPE, RULE_UNAVAILABLE, SUPPRESSED, EXECUTION_ERROR and UNKNOWN.

## Correspondence and attribution

One rule may identify at most one finding per cell. Duplicates are AMBIGUOUS. A unique finding with the same complete identity is EXACT. Matching range content plus a compatible path, native fingerprint when available, and a reviewed rule mapping can support SUPPORTED_EQUIVALENCE. Reviewed pairs can resolve specified singleton differences. Other conflicting identities are INCOMPATIBLE. A missing match is UNMATCHED. CWE, descriptions and approximate line distance never suffice. A rule emitting many findings requires a narrower reviewed experiment.

Read the observations in A, B, C, D order. A and B use original code, C and D candidate code. A and C use original analysis. A uniform matrix is UNCHANGED. A row-only or column-only change is SOURCE_ASSOCIATED or ANALYSIS_ASSOCIATED. If the endpoints differ and both intermediate cells have the final state, either intervention suffices, giving MULTIPLE_EXPLANATIONS. Remaining binary patterns are JOINT_INTERACTION, including a change confined to a cross-run. Identity conflicts, lost scope, contradictory trials and missing observations produce IDENTITY_CHANGED, SCOPE_CHANGED, UNSTABLE or INCONCLUSIVE. Tests enumerate all 16 binary patterns.

If any cell has multiple candidates for a tracked rule, none of those candidates becomes a reference for the other cells. Populated cells for that lineage are marked ambiguous, and empty cells stay unmatched. Neither a reviewed pair nor an exception can turn that ambiguity into eligibility. ScanParity 1.0.1 supports one lineage per tracked rule.

## Investigation planning

Each request processes A and D first, then B and C. Execution is serial, so concurrency is bounded at one. Exact source and analysis identities and the repetition index permit reuse. A protected previous record must match all inputs including policy. The prior decision must also remain applicable at the time of reuse. Failed or inconsistent trials cannot be retried through reuse. Fresh collection with `--full` runs each compatible cell independently. An unavailable cell retains a reason. Maximum execution count and time apply per request to the scan loop. Git and version probes have separate ten-second limits. A later authorized request can resume from a limited record.

A repetition means a new process. Compare finding identities, scope, status, rule set and diagnostics on identical inputs. Preserve individual durations, digests and execution IDs. CONSISTENT means no observed contradiction, including single-trial cases. It cannot guarantee stability on future runs. OS changes, scheduling, external resource limits and upstream nondeterminism remain possible. Replays never count as executions.
