import { ESLint } from "eslint";
import { relative } from "node:path";
const id = "sonar/cognitive-complexity";
const results = await new ESLint({ overrideConfig: { rules: { [id]: ["error", 0] } } }).lintFiles([
  "src",
]);
const functions = [];
for (const result of results) {
  for (const diagnostic of result.messages) {
    const found = /from (\d+) to the 0 allowed/u.exec(diagnostic.message);
    if (diagnostic.ruleId !== id || !found) throw new Error(diagnostic.message);
    functions.push({
      path: relative(".", result.filePath),
      line: diagnostic.line,
      score: Number(found[1]),
    });
  }
}
const maximum = Math.max(0, ...functions.map((f) => f.score));
console.log(JSON.stringify({ maximum, limit: 15, files: results.length, functions }, null, 2));
if (maximum > 15) process.exitCode = 1;
