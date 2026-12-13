# Reproducing the evidence

Set up the [pinned engine and build](release.md). The following commands regenerate the synthetic cases and tables. Run in a disposable checkout if preserving a published evidence set. Fresh UUIDs and timings will differ.

```bash
pnpm build
node benchmarks/run.mjs
node benchmarks/table.mjs
```

To include the public-project check, set `ORIGINWARRANT_REPO` to an authorized read-only OriginWarrant clone containing both listed commits and replace the second command with `node benchmarks/run.mjs "$ORIGINWARRANT_REPO"`. [Raw attempts and records](../evidence/benchmark.json), [summary](../evidence/summary.json) and [generated tables](results.md) are retained for the run with that clone.

## Method

The deterministic [fixture](../examples/demo.mjs) creates a disposable repository with fixed authors, dates and commits. The original source includes six harmless calls. The candidate removes two calls, changes one enclosing function and renames a file. The two independent rule documents contain only local TypeScript patterns. A hand-authored oracle in the benchmark specifies all six A/B/C/D patterns, attributions and recommendations before collection. The unit suite separately checks all 16 binary matrices and uncertainty. This measures behavior on markers only.

1. The endpoint comparison executes A and D. It compares unique rule and content anchors and reports four disappearances, one moved marker and one persistent marker. All four causal explanations remain open from those two observations. Its archived matrix explicitly marks the cross-runs unavailable.
2. Full collection executes all four cells independently. Six of six expected patterns, attributions and recommendations matched, with zero wrong attributions or unsupported review recommendations. Both expected movement matches were supported.
3. Adaptive collection starts with the protected endpoint record, runs two additional scans and agrees with all six full outcomes. Counting the prerequisite scans gives four executions overall. With identical rule environments it needs two fresh scans instead of four from a cold start. Two independent trials per cell also agreed. No fixed savings are implied.

The retained experiment contains 36 fresh scans including two public-project scans. Timings are a single run per row. Scan time sums child execution intervals for newly launched scans, rounded to milliseconds. Other time includes Git, hashing, version probes, workspace preparation and cleanup, report validation and evaluation. On this small corpus identity checking dominates execution time. No claim about deployment throughput follows.

## Case studies

For every row run the three commands above. Inspect the named key under `cases` in the raw JSON. Each row assumes the pinned engine, inventory, rules and trusted collector. Binary digits are ordered A, B, C, D. Zero means an in-scope result without that marker.

| Case and record                           | Observation                                                               | Interpretation and limit                                                                                                                                               |
| ----------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source change · full/source               | 1100                                                                      | Both rule documents detect the original call. Removing it explains the change under these rules. A security property remains untested.                                 |
| Analysis change · full/analysis           | 1010                                                                      | The call persists. The candidate pattern differs. Review the detection change.                                                                                         |
| Interaction · full/joint                  | 1110                                                                      | The candidate rule requires the original enclosing function. Only the combined change drops detection. Neither change alone explains it.                               |
| Competing causes · full/multiple          | 1000                                                                      | Both independent interventions suffice. A unique cause would overstate the evidence.                                                                                   |
| Movement · full/rename and full/stable    | 1111 in both                                                              | Exact file content moved to a new name. The other marker changed range within one file. Both remain open.                                                              |
| Incomplete · limited                      | Only A and D collected                                                    | The execution limit leaves six inconclusive attributions. Unknown observations cannot support absence.                                                                 |
| Unavailable · missingRule                 | Required source rule removed from the synthetic candidate rules           | B and D are incompatible. The analysis is incomplete for all six subjects.                                                                                             |
| Ambiguous · duplicate                     | Two candidate occurrences of the tracked source call                      | Multiple matches prevent identity assignment. The duplicate case is blocked.                                                                                           |
| Applicability · receipt and applicability | The independently checked candidate file matches its fixed synthetic text | A protected matching receipt permits review for the source marker. Missing and substituted proof block. Changes to commit, rules and policy each require reassessment. |
| Stability · repeats                       | Eight independent scans, two per cell                                     | Findings and correspondence agree on this run. An injected contradiction in the planner tests blocks reuse.                                                            |

## Existing-project observation

The optional public row compares OriginWarrant commits `eef203cf4930ec23b92e4ca3b0c42ef2d1dce68d` and `25872e87c15c0cc5228cd87fb8725182e5965de6`. The same 10-file TypeScript inventory was present at both revisions. A benign schema-version marker remained present in all four cells. Two actual scans sufficed because both environments were identical. No security defect or detection discrepancy is implied.
