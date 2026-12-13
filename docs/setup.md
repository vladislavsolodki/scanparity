# Native engine setup

ScanParity 1.0.0 targets Linux x86-64 with glibc 2.34 or newer. Use Node.js 26.14.0 or newer within major 26, Git at `/usr/bin/git`, coreutils in `/usr/bin` and system CA certificates for HTTPS downloads. Use an ordinary local Git clone with complete objects. Scanner paths must be executable on the host filesystem. Hosted runners must allow native execution in the selected directory.

## Explicit provisioning

Install the ScanParity package first. npm installation has no lifecycle hook to provision a scanner. The optional helper requires Python 3.11 or newer from the standard distribution. Run the following in a trusted working directory. Pick a **new** destination beneath an existing trusted parent. Do not use a linked directory, loader path separators or dollar signs in its path.

```bash
python3 node_modules/scanparity/scripts/semgrep.py --extract-approved-wheel ./engine
export SEMGREP_BIN="$PWD/engine/semgrep-core"
```

This authorizes one HTTPS download from files.pythonhosted.org of the 1.189.0 Linux x86-64 wheel. To reproduce the historical engine separately, use the following command.

```bash
python3 node_modules/scanparity/scripts/semgrep.py --version 1.173.0 --extract-approved-wheel ./historical
export SEMGREP_HISTORICAL="$PWD/historical/semgrep-core"
```

Each wheel is checked against its SHA-256 before opening. Only a fixed native directory prefix and regular files with allowed names and bounded sizes are accepted. The helper creates the directory exclusively, extracts the executable and 26 libraries, verifies the saved manifest and only then marks the files executable. Errors remove the newly created destination. No wheel Python code is imported or installed. Keep the installation read-only to untrusted jobs. No download is needed for subsequent analysis.

An existing verified engine may be supplied instead. Point SEMGREP_BIN at the native semgrep-core or the semgrep entry point of a dedicated pip environment with exactly one Python 3 library tree. In the latter case ScanParity resolves the sibling binary without executing the launcher. Each accepted native tree must match one of the pinned manifests. Other architectures, platforms, versions, repackaged builds and arbitrary CLI wrappers are unsupported.

## Pins and licensing

| Semgrep CE                                           | manylinux_2_34_x86_64 wheel SHA-256                                | Executable and library manifest SHA-256                            |
| ---------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| [1.189.0](https://pypi.org/project/semgrep/1.189.0/) | `9e811f0c93b0ca03a3c7400aa9ba9626ff665ca077172070a0d0f97c45f88739` | `88df9405561fd96e7fd85b5c2e603aeacee2ae977d5f7ae7154237adfcc1186b` |
| [1.173.0](https://pypi.org/project/semgrep/1.173.0/) | `cb21aa06246bdd79d3e9e7f9118ec7baecb1be39cf89c46e07af13b4128d7b79` | `ef268c6326eb1249517ff50138683f58fde9ab73add12a6fd024ced79724194f` |

ScanParity is Apache-2.0. Semgrep CE is an external program. The wheels declare LGPL-2.1-or-later. See the upstream [1.189.0 license](https://github.com/semgrep/semgrep/blob/v1.189.0/LICENSE), [1.173.0 license](https://github.com/semgrep/semgrep/blob/v1.173.0/LICENSE) and [third-party notices and rule licensing](https://semgrep.dev/docs/licensing). Additional terms apply to third-party libraries and separately sourced rules. Preserve those notices and check applicable redistribution and source obligations before distributing an engine image. The npm package ships the provisioning helper and original benign marker rules. It contains no scanner, shared libraries, Registry rules, Pro components or Python wheels. Zod is installed separately by npm under its MIT license.

## Scope of verification

The adapter uses the version-specific upstream native CLI mode, argv[0] osemgrep with scan and --experimental. The [official CLI reference](https://semgrep.dev/docs/cli-reference) documents OSS-only selection, strict diagnostics, JSON, timing, memory and timeout settings. Native implementation details can change. Both exact builds were exercised. For 1.173.0 the installed standard CLI also matched normalized findings, paths, loaded IDs and diagnostics on four controlled inputs. This does not establish full launcher parity.

No login, telemetry, Pro analysis, remote rules, repository scripts, builds or inherited candidate ignore policy is needed. The engine receives a private home, scratch directory and minimal environment. Library selection is pinned to the reviewed local directory with the host loader and libc trusted. Analysis requires matching file and rule inventories and clean diagnostics. A timing entry cannot demonstrate that each rule ran on every file. For hostile source, use an externally isolated runner with egress disabled and hard resource limits.
