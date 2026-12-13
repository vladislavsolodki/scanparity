"""Rebuild twice, inspect the archive and exercise the installed public interface."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile

ROOT = Path.cwd()
OUT = ROOT / ".local/release"
PACKAGE_JSON = "package.json"
ARCHIVE_PREFIX = "package/"
PACKAGE = json.loads(Path(PACKAGE_JSON).read_text())
VERSION = PACKAGE["version"]
ARCHIVE = f"scanparity-{VERSION}.tgz"
README = "README.md"


def run(*command, cwd=ROOT, extra=None):
    env = {k: v for k, v in os.environ.items() if not k.startswith(("SONAR", "SEMGREP_"))}
    return subprocess.run(command, cwd=cwd, check=True, stdout=subprocess.PIPE,
                          env={**env, **(extra or {})}, text=True, timeout=180).stdout.rstrip("\n")


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check_release_text():
    """Keep package instructions and links aligned with the release being built."""
    notes = f"docs/release-notes-{VERSION}.md"
    changelog = re.search(r"^## (\S+)", Path("CHANGELOG.md").read_text(), re.MULTILINE)
    if not changelog or changelog[1] != VERSION:
        raise ValueError(f"Expected {VERSION} at the top of the changelog")
    for name, pattern in [
        (README, r"npm install scanparity@(\S+)"),
        ("docs/release.md", r"scanparity-([^\s`]+)\.tgz"),
        (notes, r"^# ScanParity (\S+)"),
    ]:
        if set(re.findall(pattern, Path(name).read_text(), re.MULTILINE)) != {VERSION}:
            raise ValueError(f"Expected ScanParity {VERSION} in {name}")
    for path in [Path(README), *Path("docs").glob("*.md")]:
        historical_note = re.fullmatch(r"release-notes-(\d+\.\d+\.\d+)", path.stem)
        expected_version = historical_note[1] if historical_note else VERSION
        text = path.read_text()
        releases = re.findall(r"\bScanParity v?(\d+(?:\.\d+)+(?:-[\w.-]+)?)", text)
        if set(releases) - {expected_version}:
            raise ValueError(f"Unexpected ScanParity version in {path}")
        refs = re.findall(r"/scanparity/blob/([^/]+)/", text)
        if set(refs) - {"v" + expected_version}:
            raise ValueError(f"Expected release links to v{expected_version} in {path}")


def manifest():
    entries = run("git", "ls-files", "-co", "--exclude-standard", "-z").rstrip("\0").split("\0")
    files = {}
    for filename in sorted(entries):
        path = Path(filename)
        if path.is_symlink() or not path.is_file():
            raise ValueError("Unexpected release input")
        files[filename] = {"mode": oct(path.stat().st_mode & 0o777), "sha256": sha(path)}
    return json.dumps(files, indent=2, sort_keys=True) + "\n"


def reconcile(committed):
    """Read-only check. Never regenerate the manifest during publication."""
    source = OUT / "source.json"
    report = json.loads((OUT / "verification.json").read_text())
    package = report["package"]
    if (source.read_text() != manifest() or sha(source) != report["source"]
            or any(report[k]["source"] != report["source"] for k in ("quality", "sonar", "package"))
            or not report["sonar"]["passed"] or not package["reproducible"]
            or package["archive"] != ARCHIVE or package["sha256"] != sha(OUT / ARCHIVE)):
        raise ValueError("Release evidence does not match the working tree or archive")
    if committed:
        expected = json.loads(source.read_text())
        tree = run("git", "ls-tree", "-r", "-z", "HEAD").rstrip("\0").split("\0")
        for item in tree:
            info, path = item.split("\t", 1)
            mode, kind, oid = info.split()
            entry = expected.pop(path, None)
            if (not entry or kind != "blob" or mode != "100" + entry["mode"][-3:]
                    or oid != run("git", "hash-object", "--no-filters", "--", path)):
                raise ValueError("Unexpected or changed committed input " + path)
        if expected or run("git", "status", "--porcelain"):
            raise ValueError("Missing or uncommitted inputs")
        print("Commit", run("git", "rev-parse", "HEAD"))
    print("Source", sha(source), "archive", package["sha256"])


def expected_members():
    files = {
        PACKAGE_JSON, README, "LICENSE", "scripts/semgrep.py", "docs/setup.md",
        "examples/original.json", "examples/candidate.json", "examples/policy.json",
        "examples/demo.mjs", "examples/run.mjs", "examples/investigate.mjs",
    }
    for path in Path("src").rglob("*.ts"):
        for suffix in [".js", ".d.ts"]:
            files.add(str(Path("dist") / path.relative_to("src").with_suffix(suffix)))
    return {ARCHIVE_PREFIX + name for name in files}


def inspect_member(tar, member, sensitive):
    if not member.isfile() or member.size > 500000:
        raise ValueError("Unsafe member")
    data = tar.extractfile(member).read()
    text = data.decode()
    if b"\0" in data or sensitive.search(text):
        raise ValueError("Binary, sensitive or local material in " + member.name)
    path = Path(member.name.removeprefix(ARCHIVE_PREFIX))
    matches = json.loads(text) == PACKAGE if path.name == PACKAGE_JSON else data == path.read_bytes()
    if not matches:
        raise ValueError("Unexpected packaged contents in " + member.name)


def inspect_archive(archive):
    expected = expected_members()
    hooks = {"preinstall", "install", "postinstall", "prepare", "prepack", "postpack"}
    if (PACKAGE["license"] != "Apache-2.0" or hooks.intersection(PACKAGE["scripts"])
            or "Apache License" not in Path("LICENSE").read_text()):
        raise ValueError("Check license and lifecycle scripts")
    sensitive = re.compile(
        r"(/home/|/Users/|/mnt/[a-z]/|/tmp/scanparity|SONAR_(TOKEN|HOST_URL)|sq[apu]_[A-Za-z0-9]{20,}"
        r"|npm_[a-zA-Z0-9]{30,}|BEGIN .*PRIVATE KEY|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_|_authToken"
        r"|https?://[^/\s]+:9000\b|https?://[^/\s]+:[^/\s]+@)")
    with tarfile.open(archive, "r:gz") as tar:
        members = tar.getmembers()
        if len(members) != len(expected) or set(tar.getnames()) != expected:
            raise ValueError("Unexpected archive inventory")
        for member in members:
            inspect_member(tar, member, sensitive)
    return sorted(expected)


def build(directory):
    run("pnpm", "build")
    run("npm", "pack", "--ignore-scripts", "--json", "--pack-destination", str(directory))
    return directory / ARCHIVE


def compile_examples(cwd):
    dev = PACKAGE["devDependencies"]
    run("npm", "install", "--no-fund", "--ignore-scripts", "--save-dev",
        "typescript@" + dev["typescript"], "@types/node@" + dev["@types/node"], cwd=cwd)
    snippets = []
    for path in (cwd / "node_modules/scanparity/README.md", Path("docs/integrations.md")):
        code = re.findall(r"^```ts\n(.*?)^```", path.read_text(), re.M | re.S)
        if not code:
            raise ValueError("Missing TypeScript example")
        for snippet in code:
            name = f"example{len(snippets)}.ts"
            (cwd / name).write_text(snippet)
            snippets.append(name)
    run("node_modules/.bin/tsc", "--strict", "--noEmit", "--module", "nodenext",
        "--types", "node", *snippets, cwd=cwd)
    run("npm", "audit", "--audit-level=high", cwd=cwd)


def consume(archive):
    with tempfile.TemporaryDirectory() as temp:
        cwd = Path(temp)
        (cwd / PACKAGE_JSON).write_text('{"name":"consumer","private":true,"type":"module"}')
        run("npm", "install", "--ignore-scripts", str(archive), cwd=cwd)
        run("npm", "audit", "--audit-level=high", cwd=cwd)
        helper = "node_modules/scanparity/scripts/semgrep.py"
        scanner = run("python3", helper, "--extract-approved-wheel", "./engine", cwd=cwd)
        historical = run("python3", helper, "--version", "1.173.0", "--extract-approved-wheel",
                         "./historical", cwd=cwd)
        for support in ("scripts/consumer.mjs", "examples/demo.mjs"):
            (cwd / support).parent.mkdir()
            shutil.copyfile(support, cwd / support)
        result = json.loads(run("node", "scripts/consumer.mjs", cwd=cwd, extra={
            "SEMGREP_BIN": scanner, "SEMGREP_HISTORICAL": historical}))
        compile_examples(cwd)
        return result


def package(directory, fingerprint):
    with tempfile.TemporaryDirectory() as temp:
        archive = build(directory)
        second = build(Path(temp))
        if archive.read_bytes() != second.read_bytes():
            raise ValueError("Non-reproducible archive")
        members = inspect_archive(archive)
        result = consume(archive)
    return {
        "archive": archive.name,
        "sha256": sha(archive),
        "source": fingerprint,
        "node": run("node", "-v"),
        "npm": run("npm", "-v"),
        "pnpm": run("pnpm", "-v"),
        "version": VERSION,
        "reproducible": True,
        "files": members,
        "typescript": True,
        "consumer": result,
    }


def release(ci):
    before = manifest()
    check_release_text()
    fingerprint = hashlib.sha256(before.encode()).hexdigest()
    if ci:
        with tempfile.TemporaryDirectory() as temp:
            evidence = package(Path(temp), fingerprint)
        if manifest() != before:
            raise ValueError("Inputs changed during CI packaging")
        print(json.dumps(evidence, indent=2))
        return
    bound = OUT / "source.json"
    if not bound.is_file() or bound.read_text() != before:
        raise ValueError("Rerun verification for these inputs")
    quality = json.loads((OUT / "local.json").read_text())
    sonar = json.loads((OUT / "sonar.json").read_text())
    if not sonar["passed"] or sonar["source"] != fingerprint or quality["source"] != fingerprint:
        raise ValueError("Current quality evidence required")
    with tempfile.TemporaryDirectory() as temp:
        evidence = package(Path(temp), fingerprint)
        if manifest() != before:
            raise ValueError("Source changed during packaging")
        shutil.copyfile(Path(temp) / ARCHIVE, OUT / ARCHIVE)
    (OUT / PACKAGE_JSON).write_text(json.dumps(evidence, indent=2) + "\n")
    (OUT / "SHA256SUMS").write_text(f"{evidence['sha256']}  {ARCHIVE}\n{fingerprint}  source.json\n")
    report = {
        "source": fingerprint,
        "package": evidence,
        "quality": quality,
        "sonar": sonar,
        "benchmark": json.loads(Path("evidence/summary.json").read_text()),
        "hostedCI": "pending",
    }
    (OUT / "verification.json").write_text(json.dumps(report, indent=2) + "\n")
    reconcile(False)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("mode", choices=["release", "ci", "check", "check-commit"])
    parser.add_argument("--extract-approved-wheels", action="store_true",
                        help="Allow the package consumer to provision both pinned native engines")
    args = parser.parse_args()
    if args.mode in ("check", "check-commit"):
        reconcile(args.mode == "check-commit")
    elif args.extract_approved_wheels:
        release(args.mode == "ci")
    else:
        parser.error("Package validation requires --extract-approved-wheels")
