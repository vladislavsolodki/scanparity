# ScanParity 1.0.0

**Know why security findings change.**

ScanParity compares two Git revisions under two pinned Semgrep environments. The CLI and TypeScript API distinguish source changes, analysis changes, interactions and competing explanations. A portable record preserves observations, missing evidence and the obligations still subject to human review.

- Resume a limited comparison with compatible observations. An optional investigator can request missing scans. The collector validates every proposal and runs the scanner independently.
- Require a trusted regression receipt when policy calls for it. No finding is dismissed automatically.
- The controlled benchmark used 36 real scans. All six primary cases matched their expected attributions and recommendations. Incomplete and ambiguous examples remain blocked.

Use Linux x86-64, Node 26.14+ within major 26, Git and a separately provisioned Semgrep CE 1.189.0 or 1.173.0 engine. The scope is a bounded TypeScript inventory, one lineage per tracked rule and serial execution. Scanner silence cannot prove a fix.

Install `scanparity@1.0.0` from npm and provision an approved engine. ScanParity is licensed under Apache-2.0. [npm package](https://www.npmjs.com/package/scanparity) · [Quickstart](https://github.com/vladislavsolodki/scanparity/blob/v1.0.0/README.md#quickstart) · [Engine setup](https://github.com/vladislavsolodki/scanparity/blob/v1.0.0/docs/setup.md) · [Measured cases](https://github.com/vladislavsolodki/scanparity/blob/v1.0.0/docs/results.md)
