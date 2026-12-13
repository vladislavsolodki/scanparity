# Contributing to ScanParity

Start with the [build and test instructions](docs/release.md#build-and-test). Keep changes focused on the evidence required to explain a finding or review its closure.

- Explain which behavior changes. For each new path to a successful review, include a case that must still block.
- Use harmless synthetic markers for fixtures. Exercise scanner behavior with the pinned native engines and distinguish mock results from measured observations.
- Run `pnpm verify`. Check workflow changes with actionlint and shell scripts with ShellCheck. For changes to attribution or reuse, reproduce the [benchmark](docs/evaluation.md) and explain any differences.
- Review generated files before sharing. Omit credentials, private paths, scanner caches and real application records.

Report security problems through the [private reporting process](SECURITY.md). Contributions are licensed under Apache-2.0.
