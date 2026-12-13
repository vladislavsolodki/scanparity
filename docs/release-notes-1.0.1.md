# ScanParity 1.0.1

This patch updates the installation and release verification instructions. The CLI, TypeScript API, scanner support, and evidence formats are unchanged from 1.0.0.

## Install from GitHub

Download `scanparity-1.0.1.tgz`, `source.json`, and `SHA256SUMS` from the release assets. Run the following in the directory containing all three files.

```bash
sha256sum --check SHA256SUMS &&
  npm install --ignore-scripts ./scanparity-1.0.1.tgz
```

Provision a supported Semgrep engine separately, then run the packaged example. [Engine setup](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/docs/setup.md) · [Quickstart](https://github.com/vladislavsolodki/scanparity/blob/v1.0.1/README.md#quickstart)

The package supports Linux x86-64, Node.js 26.14.0 or later within 26.x, and Semgrep CE 1.189.0 or 1.173.0. Released under Apache-2.0.
