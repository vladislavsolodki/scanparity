import { expect, it } from "vitest";
import { fixture } from "../examples/demo.mjs";
import { environment, isolated, runtime } from "../src/environment.js";
import { snapshot } from "../src/snapshot.js";
import { semgrep } from "../src/semgrep.js";
import { scanner, policy, rules, inputs, source, example } from "./helpers.js";
import { parseReport } from "../src/report.js";
import { parseRules } from "../src/policy.js";
import { execute, temporary } from "../src/process.js";
import { mkdirSync, writeFileSync, symlinkSync, existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";

it("scans committed TypeScript with real Semgrep OSS without reading dirty files", async () => {
  const f = fixture();
  try {
    writeFileSync(join(f.root, "src/markers.ts"), "dirty");
    const base = await snapshot(f.root, f.base, policy);
    const env = await environment(scanner, rules);
    const run = await semgrep.scan(base, env, 25000);
    expect(run.status).toBe("COMPLETE");
    expect(run.findings.map((x) => x.rule).sort()).toEqual([...policy.required].sort());
    expect(run.scanned).toEqual(["src/before.ts", "src/markers.ts"]);
    expect((await semgrep.scan(base, env, 1)).status).not.toBe("COMPLETE");
    await expect(semgrep.scan(base, { ...env, rules: example("candidate") }, 3000)).rejects.toThrow(
      "Mutable",
    );
    base.blobs.get("src/markers.ts")![0] = 0;
    await expect(semgrep.scan(base, env, 3000)).rejects.toThrow("Source changed");
  } finally {
    f.dispose();
  }
});
it("requires reviewed rule contents", () => {
  expect(() => parseRules(example("candidate"), policy.original)).toThrow("Unapproved");
  const bad = example("candidate");
  bad.rules.push(bad.rules[0]);
  expect(() => parseRules(bad, policy.candidate)).toThrow();
});
it("selects only approved scope and refuses unsupported Git objects", async () => {
  const f = fixture();
  try {
    const take = () => snapshot(f.root, f.git("rev-parse", "HEAD"), policy);
    const add = (name: string, body: string) => {
      writeFileSync(join(f.root, name), body);
      f.git("add", "src");
      f.git("commit", "-qm", "test");
    };
    await expect(snapshot(f.root, "HEAD", policy)).rejects.toThrow();
    await expect(snapshot(f.root, "0".repeat(40), policy)).rejects.toThrow();
    expect(
      (await snapshot(f.root, f.head, { ...policy, exclude: ["src/after.ts"] })).identity.excluded,
    ).toHaveLength(1);
    add("src/test.ts", "version https://git-lfs.github.com/spec/v1\n");
    await expect(take()).rejects.toThrow("LFS");
    add("src/test.ts", "ok");
    add("src/test.js", "test");
    await expect(take()).rejects.toThrow("Unsupported");
    f.git("rm", "-q", "src/test.js");
    symlinkSync("markers.ts", join(f.root, "src/link.ts"));
    f.git("add", "src");
    f.git("commit", "-qm", "link");
    await expect(take()).rejects.toThrow("Git entry");
  } finally {
    f.dispose();
  }
});
it("does not promote missing or contradictory scanner output to silence", () => {
  const snap = { identity: source(), blobs: new Map([["src/a.ts", Buffer.from("source()")]]) };
  const env = inputs().original;
  const raw = {
    version: env.version,
    engine_requested: "OSS",
    paths: { scanned: ["src/a.ts"] },
    results: [],
    errors: [],
    skipped_rules: [],
    time: { targets: [{ path: "src/a.ts", num_bytes: 8 }], rules: env.ids, fixpoint_timeouts: [] },
  };
  const parse = (change: object) => parseReport({ ...raw, ...change }, snap, env);
  expect(parse({}).diagnostics).toEqual([]);
  expect(() => parse({ version: "wrong" })).toThrow();
  expect(() => parse({ time: {} })).toThrow();
  expect(parse({ paths: { scanned: [], skipped: [{ path: "src/a.ts" }] } }).diagnostics).toContain(
    "SCOPE",
  );
  expect(parse({ skipped_rules: [{}] }).diagnostics).toContain("RULES");
  expect(parse({ time: { ...raw.time, fixpoint_timeouts: [1] } }).diagnostics).toContain("TIMEOUT");
  expect(
    parse({ errors: [{ type: "Parse Error" }, { type: "Timeout" }, { type: "Other" }] })
      .diagnostics,
  ).toEqual(["PARSE_ERROR", "SCANNER_ERROR", "TIMEOUT"]);
});
it("bounds subprocesses and always cleans up", async () => {
  let folder = "";
  await temporary(async (cwd) => {
    folder = cwd;
    const command = (name: string, args: string[], signal?: AbortSignal) =>
      execute(name, args, { cwd, env: {}, timeout: 100, signal, limit: 10 });
    await expect(command("/usr/bin/sleep", ["2"])).rejects.toThrow("Timeout");
    await expect(command("/usr/bin/yes", [])).rejects.toThrow("Output");
    await expect(command("/absent", [])).rejects.toThrow();
    await expect(command("/usr/bin/sleep", ["2"], AbortSignal.timeout(10))).rejects.toThrow(
      "Cancelled",
    );
  });
  expect(existsSync(folder)).toBe(false);
});
it("exercises adapter failures separately from scanner acceptance", async () => {
  const snap = { identity: source(), blobs: new Map([["src/a.ts", Buffer.from("source()")]]) };
  const fake = (executable: string, ms = 2000, signal?: AbortSignal) =>
    semgrep.scan(snap, { identity: inputs().original, executable, rules }, ms, signal);
  expect((await fake("/usr/bin/true")).diagnostics).toContain("INVALID_REPORT");
  expect((await fake("/usr/bin/false")).diagnostics).toContain("EXECUTION");
  expect((await fake("/not-installed")).diagnostics).toContain("EXECUTION");
  await temporary(async (dir) => {
    const emitter = join(dir, "flood");
    writeFileSync(
      emitter,
      "#!" + process.execPath + "\nprocess.stdout.write(Buffer.alloc(5000000))",
      { mode: 0o700 },
    );
    expect((await fake(emitter)).diagnostics).toContain("OUTPUT_LIMIT");
    writeFileSync(emitter, "#!" + process.execPath + "\nsetTimeout(()=>{},5000)");
    expect((await fake(emitter, 100)).diagnostics).toContain("TIMEOUT");
    expect((await fake(emitter, 2000, AbortSignal.timeout(100))).diagnostics).toContain(
      "CANCELLED",
    );
  });
  expect((await fake(scanner, 2000, AbortSignal.abort())).diagnostics).toContain("CANCELLED");
});
it("checks native Semgrep identities and ignores a Python launcher when resolving an isolated installation", async () => {
  const real = await environment(scanner, rules);
  await temporary(async (dir) => {
    const bin = join(dir, "bin"),
      layout = join(dir, "lib/python3.12/site-packages/semgrep/bin");
    mkdirSync(bin);
    mkdirSync(layout, { recursive: true });
    const shim = join(bin, "semgrep");
    writeFileSync(shim, "inert", { mode: 0o400 });
    symlinkSync(real.executable, join(layout, "semgrep-core"));
    expect((await environment(shim, rules)).identity).toEqual(real.identity);
    unlinkSync(join(layout, "semgrep-core"));
    const alternate = join(dir, "different");
    writeFileSync(alternate, "inert");
    symlinkSync(alternate, join(layout, "semgrep-core"));
    await expect(environment(shim, rules)).rejects.toThrow("Unsafe native engine path");
    await expect(runtime(join(dir, "path:entry/semgrep-core"))).rejects.toThrow("Unsafe");
    expect(isolated(real.executable, dir, "1.190.0")).toEqual({
      PATH: "/usr/bin",
      HOME: dir,
      TMPDIR: dir,
      LANG: "C.UTF-8",
      SEMGREP_ENABLE_VERSION_CHECK: "0",
      SEMGREP_SEND_METRICS: "off",
    });
    expect(isolated(real.executable, dir, "1.189.0")).toHaveProperty(
      "LD_LIBRARY_PATH",
      expect.stringMatching(/[/]libs$/u),
    );
    const wrong = join(bin, "semgrep-core");
    writeFileSync(wrong, "changed");
    const libs = join(bin, "libs");
    symlinkSync(dir, libs);
    await expect(environment(wrong, rules)).rejects.toThrow("direct library");
    unlinkSync(libs);
    mkdirSync(libs);
    await expect(environment(wrong, rules)).rejects.toThrow("library inventory");
    for (let i = 0; i < 26; i++) writeFileSync(join(libs, "lib" + i), "different");
    await expect(environment(wrong, rules)).rejects.toThrow("Unrecognized Semgrep binary");
  });
});
it("retains scanner diagnostics for a deliberately incomplete synthetic parse", async () => {
  const f = fixture();
  try {
    writeFileSync(join(f.root, "src/markers.ts"), "source();\nconst broken = ( ;\n");
    f.git("commit", "-qam", "invalid synthetic syntax");
    const s = await snapshot(f.root, f.git("rev-parse", "HEAD"), policy);
    const env = await environment(scanner, rules);
    const r = await semgrep.scan(s, env, 10000);
    expect(r.status).not.toBe("COMPLETE");
    expect(r.diagnostics).toContain("PARSE_ERROR");
  } finally {
    f.dispose();
  }
});
