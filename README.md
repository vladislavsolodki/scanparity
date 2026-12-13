# ScanParity

**Know why security findings change.**

[![npm version](https://img.shields.io/npm/v/scanparity)](https://www.npmjs.com/package/scanparity)
[![Apache-2.0 license](https://img.shields.io/github/license/vladislavsolodki/scanparity)](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/LICENSE)
[![Verify](https://github.com/vladislavsolodki/scanparity/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/vladislavsolodki/scanparity/actions/workflows/verify.yml)
[![CodeQL](https://github.com/vladislavsolodki/scanparity/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/vladislavsolodki/scanparity/actions/workflows/codeql.yml)
[![Supported Node.js](https://img.shields.io/node/v/scanparity)](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/package.json)

ScanParity 1.0.1 is a command-line tool and TypeScript library for teams reviewing Semgrep findings. Give it two Git commits, two rule sets and a review policy. It explains which changes affected detection and saves a JSON record you can replay.

## The engineering problem

A finding vanishes after a pull request. The source changed, but so did the analysis rules. Which change explains the result? ScanParity runs the two missing comparisons, checks coverage of the required files and rules, and records what still needs human review. Scanner silence alone cannot establish a fix.

## Four observations, one decision

The [working example](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/examples/run.mjs) uses harmless TypeScript markers. A and D show what changed between scans. B and C change one input at a time. All four findings below disappear between A and D.

| Marker   | A · old code, old rules | B · old code, new rules | C · new code, old rules | D · new code, new rules | Explanation            |
| -------- | ----------------------- | ----------------------- | ----------------------- | ----------------------- | ---------------------- |
| source   | Yes                     | Yes                     | No                      | No                      | Source-associated      |
| analysis | Yes                     | No                      | Yes                     | No                      | Analysis-associated    |
| joint    | Yes                     | Yes                     | Yes                     | No                      | Joint interaction      |
| multiple | Yes                     | No                      | No                      | No                      | Either change suffices |

“No” requires completed, in-scope analysis. Only the first row is eligible for closure review under the sample policy. If the policy requires independent regression evidence, that evidence must also pass verification. No finding is dismissed automatically.

## Supported environments

Linux x86-64 with glibc 2.34+, Node.js 26.14.0 or later within 26.x, Git at `/usr/bin/git` and **Semgrep CE 1.189.0 or 1.173.0** from the pinned Linux wheels. The optional helper needs Python 3.11+. The native interface is version-specific. No AI account is needed.

## Installation

**1. Install ScanParity.** Use a clean npm project outside the repository you plan to analyze. Install the pinned version from npm or use the verified archive from the [GitHub release](https://github.com/vladislavsolodki/scanparity/releases/tag/v1.0.1).

```bash
npm install scanparity@1.0.1
```

For the release archive, download and [check the checksums](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/docs/release.md#check-the-archive), then install the verified tarball.

```bash
npm install --ignore-scripts ./scanparity-1.0.1.tgz
```

**2. Provision Semgrep.** This explicit download checks the upstream wheel and native files. Use a new directory in a trusted location. npm installation never downloads a scanner. See [setup](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/docs/setup.md) for existing installations, the historical build and licenses.

```bash
python3 node_modules/scanparity/scripts/semgrep.py --extract-approved-wheel ./engine
export SEMGREP_BIN="$PWD/engine/semgrep-core"
```

## Quickstart

**3. Run the example.** It creates a disposable Git history, scans both revisions, saves and checks a record, then removes the history. Use a fresh output filename.

```bash
node node_modules/scanparity/examples/run.mjs closure.json
npx --no-install scanparity replay --record closure.json --markdown
```

**Both commands intentionally exit 2.** Run each separately if your shell stops on a nonzero exit. The example prints the six rules and writes `closure.json`. Replay shows the observations and recommendations.

- `source` is eligible for human review because both rule sets stop detecting it after the code change.
- `analysis` still appears under the old rules. Review the rule change before closing the finding.
- The combined verdict is `BLOCK`. At least one finding still needs attention.

A valid replay always exits 2. Use `verify` to check whether a record still applies.

## Compare repository revisions

Use an ordinary Git clone with both commits available. ScanParity reads committed TypeScript files and ignores working-tree edits. Keep the executable, collector, policy and rules outside candidate control.

1. Set `REPO` to the clone and `TRUSTED` to a protected directory. Set `BASE_SHA` and `HEAD_SHA` to the full commit IDs under review.
2. Start with the [sample policy](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/examples/policy.json), [original rules](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/examples/original.json) and [candidate rules](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/examples/candidate.json) in `node_modules/scanparity/examples`. Copy all three files into `TRUSTED`. Replace the synthetic markers with your reviewed TypeScript patterns. Set `repository`, `scope`, `required` and `track` for your project. See the [field reference](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/docs/evidence.md#authority).
3. Review both rule documents. Put each printed `digest` value in the matching `original` or `candidate` policy field.

```bash
npx --no-install scanparity digest --file "$TRUSTED/original.json"
npx --no-install scanparity digest --file "$TRUSTED/candidate.json"
```

The following Bash commands validate the policy and rule pins, then run the comparison. Omit `--markdown` for JSON output. Use `--candidate-scanner` in the input array only when comparing two approved engine builds.

```bash
config=(--policy "$TRUSTED/policy.json" --original "$TRUSTED/original.json" --candidate "$TRUSTED/candidate.json")
inputs=("${config[@]}" --repo "$REPO" --base "$BASE_SHA" --head "$HEAD_SHA" --scanner "$SEMGREP_BIN")
npx --no-install scanparity validate "${config[@]}" &&
  npx --no-install scanparity compare "${inputs[@]}" --out comparison.json --markdown
```

Keep the record ID from the trusted collector separately. To check a transported record, set `TRUSTED_RECORD_ID` from that protected copy. Never take the expected ID from the file being checked.

```bash
npx --no-install scanparity verify "${inputs[@]}" --record comparison.json --expected "$TRUSTED_RECORD_ID"
```

`REVIEW` leaves approval to a human. `BLOCK` means obligations remain open. `REASSESS` means you need fresh evidence because the inputs or time-dependent decision changed.

| Exit | Meaning                                                                                                        |
| ---- | -------------------------------------------------------------------------------------------------------------- |
| 0    | All tracked subjects eligible for human review or covered by valid exceptions, or a successful utility command |
| 1    | Invalid inputs or failed operation                                                                             |
| 2    | Blocked, reassessment needed or replay for inspection                                                          |
| 130  | Interrupted CLI operation                                                                                      |

## Agent-assisted investigations

In this example, a two-scan budget leaves B and C missing. An investigator gets the missing cell letters and a single permitted action. ScanParity validates its proposal, rechecks the trusted inputs, collects B and C independently and recomputes the verdict. The reply cannot supply findings, change policy or approve closure.

```bash
node node_modules/scanparity/examples/investigate.mjs
```

This example uses a deterministic proposer with real scans. Expect two new scans, two reused observations and `BLOCK` (exit 2). In an [authorized Codex run](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/evidence/codex.json), the model requested the same B and C. [Fresh verification](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/evidence/agent-check.json) exercised that saved reply without another model call. See [provider isolation and CI](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/docs/integrations.md).

## Measured validation

[36 real Semgrep scans](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/docs/results.md) covered controlled TypeScript markers and a read-only existing-project check. All six primary cases matched the predeclared expectations, with zero incorrect attributions or closure recommendations. Adaptive and full decisions agreed in all six. Resuming from A and D required two additional scans, four including the initial pair. Identical analysis environments needed two scans from scratch versus four in full mode.

The [corpus](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/docs/evaluation.md) retains incomplete and ambiguous cases. These measurements describe this experiment only. They do not estimate vulnerability detection accuracy.

## Public TypeScript API

```ts
import { compare, prepare, replay, verify, type Request } from "scanparity";

export async function inspect(request: Request) {
  const { record } = await compare(request);
  const saved = JSON.stringify(record);
  const historical = replay(JSON.parse(saved));
  const current = (await prepare(request)).inputs;
  const status = verify({ record: historical, expected: record.id }, current);
  return { historical, status };
}
```

Inspect the verdict even when the API call completes successfully. Persist the collector's ID separately in real integrations.

## Security model and limitations

- One bounded directory of committed TypeScript files, local reviewed rules, one lineage per tracked rule and serial execution. Multiple matches require review.
- A rule in the timing inventory does not prove execution on every file. Processing a file cannot prove complete analysis. `NOT_REPORTED` cannot establish vulnerability absence.
- Trust the protected collector, repository mapping, host and separately retained record ID. Isolate hostile source externally. A digest alone cannot establish provenance.
- Policies may require independent, scoped regression receipts. Raw OriginWarrant evidence lacks the required source binding. Integration remains incomplete.
- `REVIEW` leaves human approval pending. ScanParity never fixes code or dismisses alerts.

## Documentation

- [Setup and compatibility](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/docs/setup.md) · [Policies and evidence](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/docs/evidence.md) · [Architecture](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/docs/architecture.md)
- [CI and agents](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/docs/integrations.md) · [Threat model](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/docs/threat-model.md) · [Internal review](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/docs/security-review.md)
- [Evaluation](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/docs/evaluation.md) · [Evidence index](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/docs/traceability.md) · [Related work](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/docs/research.md) · [Verify a release](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/docs/release.md) · [Contributing](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/CONTRIBUTING.md)

## License

[Apache-2.0](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/LICENSE). Semgrep is provisioned separately under its [own terms](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/docs/setup.md#pins-and-licensing).
