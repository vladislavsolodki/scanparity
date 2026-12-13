import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const tests = JSON.parse(readFileSync("coverage/tests.json", "utf8"));
if (
  tests.success !== true ||
  !Number.isSafeInteger(tests.numTotalTests) ||
  tests.numTotalTests <= 0 ||
  tests.numPassedTests !== tests.numTotalTests ||
  tests.numFailedTests !== 0 ||
  tests.numPendingTests !== 0 ||
  tests.numTodoTests !== 0
) {
  throw new Error("Expected a complete test run without failed, skipped or pending tests");
}

const coverage = JSON.parse(readFileSync("coverage/coverage-summary.json", "utf8"));
function insufficient(pct) {
  return !Number.isFinite(pct) || pct <= 90;
}
const paths = readdirSync("src", { recursive: true }).filter((p) => p.endsWith(".ts"));
for (const name of paths) {
  const file = coverage[resolve("src", name)];
  if (!file || (file.lines.total && insufficient(file.lines.pct)))
    throw new Error("Insufficient line coverage in " + name);
}
for (const kind of ["lines", "branches", "functions", "statements"]) {
  if (insufficient(coverage.total[kind].pct)) throw new Error("Insufficient coverage of " + kind);
}
