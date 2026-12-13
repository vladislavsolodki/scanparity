# Verify a release or build from source

## Check the archive

Use npm to download the published 1.0.0 package into a new directory. Confirm its expected digest through a trusted channel. The [GitHub release](https://github.com/vladislavsolodki/scanparity/releases/tag/v1.0.0) points to the tagged source tree and also provides GitHub-generated source archives.

```bash
npm pack --ignore-scripts scanparity@1.0.0
printf '%s\n' 'dd9d9221b9e0614c703cc33a2b0f52b0e8ff4e08169995c6bbf8a7409f52d9de  scanparity-1.0.0.tgz' | sha256sum --check
```

The npm archive must report `OK`. GitHub's generated source archives contain the repository tree. The npm tarball contains the compiled distribution and its installation files.

If the GitHub release includes a separate npm tarball, `source.json` and `SHA256SUMS`, place all three in the same directory and run `sha256sum --check SHA256SUMS`. Both entries must report `OK`. The source manifest records the paths, modes and SHA-256 digests of the tagged source files.

To install the checked archive in an npm project, set `ARCHIVE` to its absolute path and run `npm install --ignore-scripts "$ARCHIVE"`. Continue with [engine setup](setup.md) and the [quickstart](../README.md#quickstart).

## Build and test

For contributors, use a reviewed checkout and the [supported platform](setup.md). Use Node.js 26.15.0 and pnpm 12.29.0 to reproduce the project checks. The [package manifest](../package.json) and lockfile pin the compiler, test tools and dependencies. The following commands explicitly download two checksum-pinned wheels into fresh directories. If you already have both approved engines, set the two variables to their paths and skip the downloads.

```bash
pnpm install --frozen-lockfile --ignore-scripts --strict-peer-dependencies
mkdir -p .engine
python3 scripts/semgrep.py --extract-approved-wheel .engine/current
python3 scripts/semgrep.py --version 1.173.0 --extract-approved-wheel .engine/historical
export SEMGREP_BIN="$PWD/.engine/current/semgrep-core"
export SEMGREP_HISTORICAL="$PWD/.engine/historical/semgrep-core"
python3 scripts/test_semgrep.py
pnpm verify
node scripts/review.mjs
node scripts/check-engines.mjs --check
```

The checks cover formatting, strict compilation, lint, complexity, coverage, dependency advisories, actual scans and CLI trust boundaries. The last command also replays the saved investigator proposal against fresh observations. No AI account is required. See [evaluation](evaluation.md) to reproduce the benchmark.

## Test the distributable

Use npm 12.2.3 to reproduce the release build. [Verify](../.github/workflows/verify.yml) runs the same package checks with the npm version bundled with Node.js 26.15.0.

```bash
python3 scripts/release.py ci --extract-approved-wheels
```

The check compares the documentation, changelog, install command and release links with the version in `package.json`. It builds the package twice, compares the archives byte for byte, checks their contents and installs the result into a temporary npm consumer. The explicit flag lets that consumer use the packaged helper to provision both engines again. The consumer compiles the TypeScript examples, runs the CLI and checks replay and changed inputs. No registry publication takes place.

Release maintainers additionally check the [quality gate](../scripts/sonar.py) against the exact source manifest. Contributors can build and run the test suite without access to any private service.
