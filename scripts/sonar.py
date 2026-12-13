"""Verify the submitted analysis without exporting the server location or credentials."""
import hashlib
import json
import os
import sys
import time
import subprocess
from release import OUT, manifest, sha
from pathlib import Path
from urllib import parse, request, error

KEY = "scanparity"
RATINGS = ["reliability_rating", "security_rating", "sqale_rating"]
REQUIRED = RATINGS + ["coverage", "duplicated_lines_density", "violations", "security_hotspots"]
OPTIONAL = ["new_coverage", "new_duplicated_lines_density", "security_hotspots_reviewed"]


class LocalOnly(request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def check(value, problem):
    if not value:
        raise ValueError(problem)


def verify():
    base = os.environ["SONAR_HOST_URL"].rstrip("/")
    opener = request.build_opener(LocalOnly, request.ProxyHandler({}))

    def api(endpoint, **params):
        query = parse.urlencode(params)
        req = request.Request(f"{base}/api/{endpoint}?{query}")
        req.add_header("Authorization", "Bearer " + os.environ["SONAR_TOKEN"])
        try:
            with opener.open(req, timeout=15) as result:
                return json.load(result)
        except error.URLError:
            raise ValueError("Check authorized connection to " + endpoint) from None

    project = api("components/show", component=KEY)["component"]
    check(project["key"] == KEY and project["name"] == "ScanParity", "Unexpected project")
    profiles = {}
    for profile in api("qualityprofiles/search", project=KEY)["profiles"]:
        language = profile["language"]
        if language not in ("js", "ts"):
            continue
        rule = {"js": "javascript", "ts": "typescript"}[language] + ":S3776"
        active = api("rules/show", key=rule, actives="true")["actives"]
        limits = [int(p["value"]) for a in active if a["qProfile"] == profile["key"]
                  for p in a["params"] if p["key"] == "threshold"]
        check(len(limits) == 1 and limits[0] <= 15, "Missing complexity enforcement")
        profiles[language] = {"name": profile["name"], "S3776": limits[0]}
    check(set(profiles) == {"js", "ts"}, "Missing quality profiles")
    fingerprint = hashlib.sha256(Path(".local/release/source.json").read_bytes()).hexdigest()

    def current():
        latest = api("project_analyses/search", project=KEY, ps=1)["analyses"][0]
        check(latest.get("buildString") == fingerprint, "Analysis has a different manifest")
        return latest["key"]

    report = Path(".scannerwork/report-task.txt").read_text().splitlines()
    submitted = {key: value for key, sep, value in (row.partition("=") for row in report) if sep}
    check(submitted["projectKey"] == KEY and submitted["serverUrl"].rstrip("/") == base, "Wrong target")
    for _ in range(120):
        task = api("ce/task", id=submitted["ceTaskId"])["task"]
        if task["status"] not in ("PENDING", "IN_PROGRESS"):
            break
        time.sleep(2)
    check(task["status"] == "SUCCESS" and task["componentKey"] == KEY, "Compute task failed")
    analysis = task["analysisId"]
    check(current() == analysis, "Analysis superseded")
    gate = api("qualitygates/get_by_project", project=KEY)["qualityGate"]
    result = api("qualitygates/project_status", analysisId=analysis)["projectStatus"]
    measures = api("measures/component", component=KEY, metricKeys=",".join(REQUIRED + OPTIONAL))
    values = {row["metric"]: float(row.get("value", row.get("period", {}).get("value")))
              for row in measures["component"]["measures"]}
    missing = set(REQUIRED + OPTIONAL) - values.keys()
    issues = api("issues/search", components=KEY, resolved="false", ps=1)["paging"]["total"]
    hotspots = api("hotspots/search", projectKey=KEY, status="TO_REVIEW", ps=1)["paging"]["total"]
    tree = api("measures/component_tree", component=KEY, qualifiers="FIL", ps=500,
               metricKeys="line_coverage,lines_to_cover")
    inventory = {str(f) for f in Path("src").rglob("*.ts")}
    files = {f["path"]: {m["metric"]: float(m["value"]) for m in f["measures"]}
             for f in tree["components"] if f["path"].startswith("src/")}
    minimum = min(m.get("line_coverage", 0) for m in files.values() if m.get("lines_to_cover", 0))
    check(current() == analysis, "Concurrent analysis")
    passed = (gate["name"] == "PublicProjects" and gate["default"] is False
              and result["status"] == "OK" and not set(REQUIRED).intersection(missing)
              and all(values[k] == 1 for k in RATINGS) and minimum > 90
              and all(values[k] > 90 for k in ["coverage", "new_coverage"] if k in values)
              and all(values[k] < 1 for k in ["duplicated_lines_density", "new_duplicated_lines_density"] if k in values)
              and inventory == files.keys() and issues == hotspots == values["violations"] == 0)
    return {
        "passed": passed,
        "source": fingerprint,
        "profiles": profiles,
        "project": KEY,
        "task": task["id"],
        "analysis": analysis,
        "gate": gate["name"],
        "explicit": gate["default"] is False,
        "status": result["status"],
        "measures": values,
        "unavailable": sorted(missing),
        "files": files,
        "minimum": minimum,
        "unresolved": issues,
        "unreviewed": hotspots,
        "inventoryMatches": inventory == files.keys(),
    }


def scan():
    """Submit only the verified tree, with the manifest digest as server build string."""
    source = OUT / "source.json"
    local = json.loads((OUT / "local.json").read_text())
    check(source.read_text() == manifest() and local["source"] == sha(source), "Source changed")
    check(local["lcov"] == sha(Path("coverage/lcov.info")), "Coverage changed")
    command = ["sonar-scanner", "-Dsonar.buildString=" + local["source"],
               "-Dsonar.projectVersion=" + local["version"]]
    result = subprocess.run(command, timeout=300, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    check(result.returncode == 0, "Scanner failed. Inspect diagnostics in an authorized environment")
    check(source.read_text() == manifest(), "Inputs changed during analysis")


if __name__ == "__main__":
    if sys.argv[1:] == ["--scan"]:
        scan()
    evidence = verify()
    (OUT / "sonar.json").write_text(json.dumps(evidence, indent=2) + "\n")
    print(json.dumps(evidence, indent=2))
    sys.exit(0 if evidence["passed"] else 1)
