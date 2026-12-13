# Evidence index

The JSON files below contain controlled observations and their decisions. Use the linked tests to see which conditions must hold before a finding can enter human review.

| Check                                   | Evidence                                                                                                                                                   | Reproduction or tests                                                                          |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Engine identity and output              | [First matrix](../evidence/first-matrix.json), [cross-version record](../evidence/cross-version.json) and [launcher comparison](../evidence/launcher.json) | [Scanner tests](../tests/scanner.test.ts) and [provisioning tests](../scripts/test_semgrep.py) |
| Attribution and correspondence          | [Measured cases](results.md) and [raw records](../evidence/benchmark.json)                                                                                 | [All 16 binary matrices and uncertainty](../tests/attribution.test.ts)                         |
| Budgets, reuse and independent receipts | [Benchmark summary](../evidence/summary.json)                                                                                                              | [Planner](../tests/planner.test.ts) and [record tests](../tests/record.test.ts)                |
| Agent authority                         | [Recorded request and reply](../evidence/codex.json) and [fresh scanner verification](../evidence/agent-check.json)                                        | [Agent tests](../tests/agent.test.ts) and [engine comparison](../scripts/check-engines.mjs)    |
| Protected policy and CLI behavior       | [Independent CLI results](../evidence/review.json)                                                                                                         | [CLI tests](../tests/command.test.ts) and [review harness](../scripts/review.mjs)              |
| Package contents and installed examples | [Verification workflow](../.github/workflows/verify.yml)                                                                                                   | [Build instructions](release.md) and [clean consumer](../scripts/consumer.mjs)                 |

The cross-version record changes both the engine and rule documents. It cannot isolate the effect of upgrading just the engine. The [evaluation guide](evaluation.md) describes each control and the retained incomplete cases.
