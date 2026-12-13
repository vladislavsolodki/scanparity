"""Run local checks on a fixed manifest and retain portable, path-free measurements."""
import json
import os
from pathlib import Path
import subprocess
from release import OUT, ROOT, VERSION, manifest, sha


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def read(path):
    return json.loads(Path(path).read_text())


def run(*args, json_result=False):
    clean = {k: v for k, v in os.environ.items() if not k.startswith("SONAR")}
    done = subprocess.run(args, check=True, env=clean, timeout=300, text=True,
                          stdout=subprocess.PIPE if json_result else None)
    if json_result:
        return json.loads(done.stdout)


def main():
    OUT.mkdir(exist_ok=True, parents=True)
    source = OUT / "source.json"
    source.write_text(manifest())
    run("python3", "scripts/test_semgrep.py")
    run("pnpm", "verify")
    run("actionlint")
    run("shellcheck", "scripts/ci.sh")
    tests = read("coverage/tests.json")
    check(tests["success"] and tests["numPassedTests"] == tests["numTotalTests"] > 0, "Test failure")
    coverage = read("coverage/coverage-summary.json")
    totals = coverage.pop("total")
    minimum = min(item["lines"]["pct"] for item in coverage.values() if item["lines"]["total"])
    check(minimum > 90 and all(totals[k]["pct"] > 90 for k in ("statements", "lines", "branches", "functions")), "Coverage too low")
    complexity = run("node", "scripts/complexity.mjs", json_result=True)
    check(complexity["maximum"] <= 15, "Complexity limit exceeded")
    audit = run("pnpm", "audit", "--json", "--audit-level", "high", json_result=True)
    security = run("node", "scripts/review.mjs", json_result=True)
    check(security == read("evidence/review.json"), "Review behavior changed")
    values = audit["metadata"]["vulnerabilities"]
    check(values["high"] == values["critical"] == 0, "High or critical dependency advisory")
    run("node", "benchmarks/table.mjs")
    run("node", "scripts/check-engines.mjs", "--check")
    check(manifest() == source.read_text(), "Inputs changed during verification")
    evidence = {
        "source": sha(source),
        "version": VERSION,
        "coverage": totals,
        "minimum": minimum,
        "complexity": complexity["maximum"],
        "tests": tests["numPassedTests"],
        "skipped": 0,
        "failed": 0,
        "audit": values,
        "lcov": sha(ROOT / "coverage/lcov.info"),
        "checks": ["prettier", "tsc", "eslint", "vitest", "actionlint", "shellcheck",
                   "provisioning", "review", "benchmark replay", "native engines",
                   "recorded proposal", "pnpm audit"],
    }
    for filename, data in [("local", evidence), ("complexity", complexity), ("audit", audit)]:
        (OUT / (filename + ".json")).write_text(json.dumps(data, indent=2) + "\n")
    print(json.dumps(evidence))


if __name__ == "__main__":
    main()
