import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir, realpath } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { lexical, digest, requireThat } from "./identity.js";
import { execute, temporary } from "./process.js";
import { environmentSchema, type Analysis, type Environment } from "./analysis.js";
import type { Rules } from "./policy.js";

export const args = [
  "scan",
  "--experimental",
  "--oss-only",
  "--json",
  "--strict",
  "--time",
  "--quiet",
  "--no-rewrite-rule-ids",
  "--disable-version-check",
  "--metrics=off",
  "--no-git-ignore",
  "--disable-nosem",
  "--jobs=1",
  "--timeout=5",
  "--max-memory=768",
  "--max-target-bytes=1000000",
  "--config=../rules.json",
  ".",
];

export function isolated(executable: string, dir: string, version: Environment["version"]) {
  return {
    PATH: "/usr/bin",
    // The current wheel has a native runpath. Children such as uname use host libraries.
    ...(version === "1.190.0" ? {} : { LD_LIBRARY_PATH: join(dirname(executable), "libs") }),
    HOME: dir,
    TMPDIR: dir,
    LANG: "C.UTF-8",

    SEMGREP_SEND_METRICS: "off",
    SEMGREP_ENABLE_VERSION_CHECK: "0",
  };
}
async function fileDigest(file: string) {
  const meta = await lstat(file);
  requireThat(meta.isFile() && meta.size <= 280_000_000, "Unexpected native file");
  const h = createHash("sha256");
  for await (const part of createReadStream(file)) h.update(part);
  return h.digest("hex");
}
// SHA-256 of the native executable and sorted library manifest from each
// reviewed x86-64 manylinux wheel. No Python entrypoint or registry resolution.
const engines = new Map<string, Environment["version"]>([
  ["ef268c6326eb1249517ff50138683f58fde9ab73add12a6fd024ced79724194f", "1.173.0"],
  ["88df9405561fd96e7fd85b5c2e603aeacee2ae977d5f7ae7154237adfcc1186b", "1.189.0"],
  ["f27291b10528657ed15b5bfe7b077474c1281db971318d78acad3a7a7ffa3764", "1.190.0"],
]);
async function core(path: string) {
  const supplied = await realpath(path);
  if (basename(supplied) === "semgrep-core") return supplied;
  requireThat(basename(supplied) === "semgrep", "Expected a Semgrep installation");
  const lib = join(dirname(supplied), "../lib");
  const python = (await readdir(lib)).filter((n) => n.startsWith("python3."));
  requireThat(python.length === 1, "Expected a dedicated Semgrep environment");
  return realpath(join(lib, python[0]!, "site-packages/semgrep/bin/semgrep-core"));
}
export async function runtime(executable: string) {
  requireThat(process.platform === "linux" && process.arch === "x64", "Linux x86-64 required");
  requireThat(
    basename(executable) === "semgrep-core" && !/[:;$]/u.test(executable),
    "Unsafe native engine path",
  );
  const bin = dirname(executable);
  requireThat(
    (await lstat(join(bin, "libs"))).isDirectory(),
    "Expected a direct library directory",
  );
  const libs = await readdir(join(bin, "libs"), { withFileTypes: true });
  requireThat(
    libs.length === 26 && libs.every((e) => e.isFile()),
    "Unrecognized scanner library inventory",
  );
  const paths = libs.map((e) => "libs/" + e.name).sort(lexical);
  const files = await Array.fromAsync(["semgrep-core", ...paths], async (path) => [
    path,
    await fileDigest(join(bin, path)),
  ]);
  return digest(files);
}
export function ruleIdentity(rules: Rules) {
  return {
    rules: digest(rules),
    ids: rules.rules.map((r) => r.id),
    metadata: rules.rules.map((r) => ({ id: r.id, severity: r.severity, content: digest(r) })),
  };
}
export async function environment(
  path: string,
  rules: Rules,
  signal?: AbortSignal,
): Promise<Analysis> {
  const executable = await core(path);
  const before = await runtime(executable);
  const expected = engines.get(before);
  requireThat(expected, "Unrecognized Semgrep binary or libraries");
  const result = await temporary((dir) =>
    execute(executable, ["scan", "--experimental", "--version"], {
      argv0: "osemgrep",
      cwd: dir,
      env: isolated(executable, dir, expected),
      timeout: 10000,
      signal,
    }),
  );
  const version = result.stdout.toString().trim();
  requireThat(result.code === 0 && version === expected, "Unsupported Semgrep release");
  const identity = environmentSchema.parse({
    adapter: "semgrep-oss/1",
    version,
    runtime: before,
    ...ruleIdentity(rules),
    arguments: args,
    language: "typescript",
    ignore: "none",
    network: "local-rules-no-metrics",
  });
  return { identity, rules, executable };
}
