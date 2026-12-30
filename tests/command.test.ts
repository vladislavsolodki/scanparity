import { it, expect, vi } from "vitest";
import { join } from "node:path";
import { writeFileSync, symlinkSync, readFileSync } from "node:fs";
import { commandLine, readJson } from "../src/command.js";
import { fixture } from "../examples/demo.mjs";
import { temporary } from "../src/process.js";
import { example, policyForScanner, scanner } from "./helpers.js";
import { digest } from "../src/identity.js";
import { prepare } from "../src/compare.js";

const originalFile = "examples/original.json";
const config = [
  "--policy",
  "examples/policy.json",
  "--original",
  originalFile,
  "--candidate",
  "examples/candidate.json",
];
it("renders CLI help through the executable entrypoint", async () => {
  const args = process.argv;
  const status = process.exitCode;
  const writer = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  try {
    process.argv = ["node", "scanparity", "--help"];
    await import("../src/cli.js");
    expect(writer).toHaveBeenCalledWith(expect.stringContaining("compare"));
    expect(process.exitCode).toBe(0);
  } finally {
    process.argv = args;
    process.exitCode = status;
    writer.mockRestore();
  }
});
it("validates trusted configuration, prints digests and fails on invalid arguments", async () => {
  const invoke = (...args: string[]) => commandLine(args);
  expect((await invoke()).code).toBe(1);
  expect((await invoke("validate", ...config)).code).toBe(0);
  expect((await invoke("digest", "--file", originalFile)).output).toContain(
    digest(example("original")),
  );
  expect((await invoke("validate", "--policy", originalFile)).code).toBe(1);
  expect((await invoke("compare", "--bad-option")).code).toBe(1);
  expect((await invoke("bad-command")).output).toContain("Unknown");
  expect((await invoke("task")).output).toContain("--record");
  expect((await invoke("replay", "--record", "not-a-record")).code).toBe(1);
  await temporary(async (dir) => {
    const name = join(dir, "input");
    symlinkSync("absent", name);
    await expect(readJson(name)).rejects.toThrow();
    await expect(readJson(dir)).rejects.toThrow("Invalid input");
  });
});
it("rejects ambiguous or ignored arguments before reading any inputs", async () => {
  for (const [command, ...args] of [
    ["validate", "--policy", "absent", ...config],
    ["validate", ...config, "--out", "ignored"],
    ["replay", "--expected", "ignored"],
    ["compare", "--candidate-scanner="],
    ["compare", "--expected", ""],
    ["verify", "--receipt", "ignored"],
  ] as const) {
    const result = await commandLine([command, ...args]);
    expect(result.code).toBe(1);
    expect(result.output).toMatch(/option/iu);
  }
  await expect(
    prepare({
      repository: ".",
      base: "",
      head: "",
      scanner,
      candidateScanner: "",
      policy: example("policy"),
      original: example("original"),
      candidate: example("candidate"),
    }),
  ).rejects.toThrow("Empty candidate scanner");
});
it("checks required rule IDs and reviewed migrations during validation", async () => {
  await temporary(async (dir) => {
    const policy = example("policy");
    const candidate = example("candidate");
    const file = join(dir, "policy.json");
    const rules = join(dir, "rules.json");
    const validate = () => {
      policy.candidate = digest(candidate);
      writeFileSync(file, JSON.stringify(policy));
      writeFileSync(rules, JSON.stringify(candidate));
      return commandLine([
        "validate",
        "--policy",
        file,
        "--original",
        originalFile,
        "--candidate",
        rules,
      ]);
    };
    const original = candidate.rules[0].id;
    candidate.rules[0].id = "replacement";
    expect((await validate()).output).toContain("Missing required candidate rule");
    policy.migrations.push({ from: original, to: "replacement", review: "approved" });
    expect((await validate()).code).toBe(0);
    candidate.rules.push({ ...candidate.rules[0], id: original });
    expect((await validate()).output).toContain("Coexisting rule identities");
    policy.required.push("absent");
    policy.migrations = [];
    expect((await validate()).output).toContain("Missing required original rule");
  });
});
it("collects, explains, replays and revalidates a CLI record then detects changed input", async () => {
  const f = fixture();
  try {
    const name = join(f.root, "result.json"),
      policy = await policyForScanner();
    const input = join(f.root, "policy.json"),
      proposal = join(f.root, "next.json");
    policy.track = ["source"];
    policy.budget.executions = 2;
    writeFileSync(input, JSON.stringify(policy));
    const args = [
      "--repo",
      f.root,
      "--base",
      f.base,
      "--head",
      f.head,
      "--scanner",
      scanner,
      "--policy",
      input,
      ...config.slice(2),
    ];
    const first = await commandLine(["compare", ...args, "--out", name, "--markdown"]);
    expect(first.output).toContain("BLOCK");
    const record = JSON.parse(readFileSync(name, "utf8"));
    const ref = ["--record", name, "--expected", record.id];
    const task = await commandLine(["task", ...ref]);
    expect(JSON.parse(task.output).missing).toEqual(["B", "C"]);
    writeFileSync(proposal, JSON.stringify({ action: "COLLECT_MISSING", cells: ["B", "C"] }));
    const completed = await commandLine(["investigate", ...args, ...ref, "--proposal", proposal]);
    expect(completed.code).toBe(0);
    const value = JSON.parse(completed.output).record;
    expect(value.decision.verdict).toBe("REVIEW");
    writeFileSync(name, JSON.stringify(value));
    const verified = ["verify", ...args, "--record", name, "--expected", value.id];
    expect((await commandLine(verified)).code).toBe(0);
    expect((await commandLine(["replay", "--record", name, "--markdown"])).output).toContain(
      "SOURCE_ASSOCIATED",
    );
    expect((await commandLine(["replay", "--record", name])).code).toBe(2);
    policy.budget.executions = 3;
    writeFileSync(input, JSON.stringify(policy));
    expect((await commandLine(verified)).code).toBe(2);
  } finally {
    f.dispose();
  }
});
