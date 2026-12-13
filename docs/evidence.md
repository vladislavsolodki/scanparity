# Obligations and evidence

ScanParity 1.0.0 uses policy format `1`, receipt format `1` and the closure record schema `scanparity/1`. These identifiers describe the data formats independently of the package version.

## Authority

The protected runner selects a repository, two full Git commit IDs, the scanner executable, pinned rules and policy outside the candidate tree. Use an immutable protected base or a separate reviewed repository. Never trust a candidate-supplied policy, collector, executable, receipt digest or prior record ID. The caller must enforce which repository the logical name denotes. ScanParity makes no remote identity lookup.

The strict runtime schemas are [policySchema and rulesSchema](../src/policy.ts) and [receiptSchema](../src/closure.ts). Unknown fields fail validation. [examples/policy.json](../examples/policy.json) is a complete example.

| Field                  | Contract                                                                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| version, repository    | Format 1 and a stable operator-assigned ID                                                                                   |
| source, scope, exclude | committed, one required production directory, exact approved excluded paths beneath it                                       |
| scanner, versions      | semgrep-oss and the accepted native release list. Pin a single release unless a change is reviewed                           |
| original, candidate    | Separate canonical SHA-256 digests of the approved rule documents                                                            |
| required, track        | Required rule IDs and a nonempty subset of closure subjects, expressed in original IDs                                       |
| migrations             | Reviewed objects with from, to and review. Mapping must be one-to-one. Both rule identities cannot coexist                   |
| correspondence         | Explicit singleton matches containing rule, base and candidate commit IDs, from and to finding digests, and review reference |
| completeness           | all-files-and-rules. Missing evidence is a blocking condition                                                                |
| exceptions             | Objects with rule, candidate commit, review reference and optional UTC expires instant. Rechecked at verification time       |
| regression             | Optional trusted expectation for the independent receipt described below                                                     |
| budget                 | executions from 0 to 12, milliseconds from 1 to 300000, repeats from 1 to 3 per cell                                         |

The pin accepts only the schema-validated JSON contents. Whitespace and key order are immaterial. Array order matters. Generate prospective pins with the CLI digest command and review each change separately. All required rules must be available even when only one lineage is under review.

Run `scanparity validate` with the three configuration files to check their schemas, both digests, the required rule IDs and any migrations. This check does not execute the scanner. During a comparison, a missing required ID produces incomplete evidence and a blocking decision. The CLI rejects repeated options, empty values and flags that do not apply to the selected command.

## Independent receipts

If the policy contains regression, require a separately trusted collector. The collector runs a reviewed verification configuration against the exact candidate and returns a version 1 receipt with these fields.

| Field                           | Required value                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------------ |
| policy                          | Canonical SHA-256 of the applicable policy with only regression.evidence set to null |
| property, configuration         | Intended property ID and SHA-256 of the approved verification configuration          |
| execution, collector            | Specific run and trusted collector IDs                                               |
| repository, commit, fingerprint | Logical repository, exact candidate commit and independent inventory fingerprint     |
| rules                           | Exact set of tracked original rule IDs to which the property applies                 |
| complete, result                | true and PASS                                                                        |

The protected expectation contains property, configuration, execution, collector and evidence. The last field is the canonical SHA-256 of the receipt obtained independently from the collector. Supply the actual document with `--receipt FILE` or `compare(request, { receipt })`. The library verifies every binding. A failed, incomplete, missing or substituted receipt blocks acceptance, including reviewed exceptions. The hash checks content integrity. The protected channel establishes provenance. Trust in collector isolation and execution belongs to the operator. [The fixture collector](../benchmarks/run.mjs) verifies an exact synthetic file property. It makes no claim about security regressions in real applications.

To avoid a circular hash, finalize the policy with the property, configuration, execution and collector selected. The trusted collector computes `receipt.policy = digest({ ...policy, regression: { ...policy.regression, evidence: null } })` using the public `digest` function. Include every other policy field exactly as parsed. Then compute `policy.regression.evidence = digest(receipt)` and distribute the finalized policy through the protected channel. The null value is an intermediate hashing input only. Any change to scope, rule pins, exceptions, budget or other obligations invalidates this receipt. Regenerate prepublication receipts that lack the policy binding.

## Decision procedure

1. Check execution identities, all required rules and scope, and repetition consistency. Missing or unstable evidence yields INSUFFICIENT_EVIDENCE. Conflicts require IDENTITY_REVIEW_REQUIRED.
2. Consider a matching unexpired REVIEWED_EXCEPTION only with complete evidence and required regression proof. A remaining detection otherwise yields KEEP_OPEN.
3. Without an original finding, remediation is not established. Any disappearance with an analysis or interaction explanation needs DETECTION_CHANGE_REVIEW_REQUIRED.
4. Only a source-associated disappearance with the required receipt, if configured, yields ELIGIBLE_FOR_CLOSURE_REVIEW. Missing proof yields REMEDIATION_NOT_ESTABLISHED.
5. The aggregate verdict is REVIEW only if every tracked item is eligible or has a valid exception. All other outcomes BLOCK. Human review is always PENDING.

## Record format scanparity/1

The [reader](../src/record.ts) validates the envelope, reconstructs all decisions from typed inputs, and compares the complete result and ID. Files are UTF-8 JSON. Canonical serialization uses compact JSON scalars, arrays in order, and object keys sorted by UTF-16 code units. Numerical domain fields are bounded integers. The ID hashes the canonical record with its id field omitted. Run UUIDs, timestamps, timing measurements and raw report digests naturally vary on re-execution.

| Field          | Contents                                                                                                                                                                                                                      |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| schema, id, at | Version, SHA-256 and UTC evaluation time                                                                                                                                                                                      |
| inputs         | Trusted policy, base and head source identities including file inventories, original and candidate analysis identities                                                                                                        |
| matrix         | A, B, C and D arrays of attempts, each bound to source and environment digests, execution ID, duration, subprocess time, exit code, diagnostics, raw stdout and stderr digests, scope, rules and normalized findings          |
| receipt        | Independent receipt or null                                                                                                                                                                                                   |
| decision       | Completeness, stability, proof status, tracked rules, A/B/C/D observations, match classes and finding digests, missing cells, alternatives, attribution, recommendation, review reference, aggregate verdict and human status |
| limitations    | Conditions on interpretation and trust                                                                                                                                                                                        |

A record contains enough normalized evidence to replay the review decision. Keep source objects, approved rule documents and the engine separately for a fresh scan. File paths and rule IDs may be sensitive. Raw source, messages, credentials, full scanner output and endpoint addresses are omitted. CLI JSON input and record files are limited to 16 MB. Retain the protected collector's ID separately from a transported copy.

`replay` checks internal consistency at the recorded instant. It has no trust anchor. `verify` also requires the independently held ID, current inputs from `prepare`, and time applicability. Input changes identify the affected axes and return REASSESS. Re-run with new evidence. Expiration can invalidate a previously usable exception. A verified blocked record is still blocked.

Use `compare(request, { prior: { record, expected } })` for explicitly authorized reuse. The CLI equivalent adds `--record FILE --expected ID` to compare. Supply current proof again if required. Reuse requires the exact input set. A prior incomplete record can supply completed attempts only when the remaining attempts were unavailable. Replayed data cannot count as new repetitions.

Reuse checks current applicability, including the collection time and expiry of previously applicable exceptions. A stale record must be collected again. A compatible completed attempt may fill another cell with the same bound source, analysis and repetition index.

## OriginWarrant

OriginWarrant 1.0.0 exposes `evidenceSchema`, `evidenceScopeSchema` and `verifyObservation`. Its [evidence format version 2](https://github.com/vladislavsolodki/originwarrant/blob/main/docs/evidence.md) binds execution, contract, scenario, observation and cleanup. It does not independently bind the ScanParity source inventory. A production integration would need a trusted runner to capture that binding, verify the expected contract, scenario and execution, and attest the scoped property. No raw OriginWarrant result is accepted as a receipt. The runtime contract engine remains independent.
