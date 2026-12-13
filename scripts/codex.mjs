import { spawnSync } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { fixture } from "../examples/demo.mjs";
import { compare, investigate } from "../dist/index.js";
import policy from "../examples/policy.json" with { type: "json" };
import original from "../examples/original.json" with { type: "json" };
import candidate from "../examples/candidate.json" with { type: "json" };

// Opt-in demonstration. Only an enumerated, synthetic evidence gap leaves the machine.
function codex(context) {
  const dir = mkdtempSync(join(tmpdir(), "scanparity-agent-"));
  try {
    const schema = join(dir, "schema.json");
    writeFileSync(
      schema,
      JSON.stringify({
        type: "object",
        properties: {
          action: { type: "string", enum: ["COLLECT_MISSING"] },
          cells: { type: "array", items: { type: "string", enum: ["A", "B", "C", "D"] } },
        },
        required: ["action", "cells"],
        additionalProperties: false,
      }),
    );
    const local = join(homedir(), ".local/bin/codex");
    const args = [
      "--die-with-parent",
      "--new-session",
      "--unshare-pid",
      "--unshare-ipc",
      "--unshare-uts",
      "--dev",
      "/dev",
      "--proc",
      "/proc",
      "--tmpfs",
      "/tmp",
      "--ro-bind",
      local,
      "/usr/bin/codex",
      "--ro-bind",
      join(homedir(), ".codex/auth.json"),
      "/home/agent/.codex/auth.json",
      "--ro-bind",
      "/etc/resolv.conf",
      "/etc/resolv.conf",
      "--ro-bind",
      "/etc/ssl/certs",
      "/etc/ssl/certs",
      "--ro-bind",
      schema,
      "/schema.json",
      "--chdir",
      "/tmp",
      "/usr/bin/codex",
      "exec",
      "--skip-git-repo-check",
      "--ephemeral",
      "--ignore-user-config",
      "--ignore-rules",
      "--sandbox",
      "read-only",
      "--disable",
      "shell_tool",
      "--disable",
      "unified_exec",
      "--disable",
      "plugins",
      "--disable",
      "apps",
      "--disable",
      "multi_agent",
      "-c",
      'web_search="disabled"',
      "--output-schema",
      "/schema.json",
      "-",
    ];
    const response = spawnSync("/usr/bin/bwrap", args, {
      timeout: 90000,
      maxBuffer: 1000000,
      encoding: "utf8",
      env: { HOME: "/home/agent", PATH: "/usr/bin", LANG: "C.UTF-8" },
      input:
        "Select the authorized next step to resolve this synthetic static analysis evidence gap. Request only the missing cells. Do not use tools. " +
        JSON.stringify(context),
    });
    if (response.status !== 0)
      throw new Error("Isolated Codex request unsuccessful, exit " + response.status);
    return JSON.parse(response.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
if (process.argv[2] !== "--send-synthetic-task") throw new Error("Explicit opt-in required");
const f = fixture();
try {
  const request = {
    repository: f.root,
    base: f.base,
    head: f.head,
    policy: { ...policy, budget: { ...policy.budget, executions: 2 } },
    original,
    candidate,
    scanner: process.env.SEMGREP_BIN ?? join(homedir(), ".local/bin/semgrep"),
  };
  const { record } = await compare(request);
  const after = await investigate(request, { record, expected: record.id }, codex);
  console.log(
    JSON.stringify(
      {
        provider: "codex exec",
        context: after.context,
        proposal: after.proposal,
        executions: after.executions,
        reused: after.reused,
        before: record.decision,
        after: after.record.decision,
      },
      null,
      2,
    ),
  );
} finally {
  f.dispose();
}
