import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// A private, disposable history. Never run Git write operations on the supplied repository.
export function fixture() {
  const root = mkdtempSync(join(tmpdir(), "scanparity-demo-"));
  const git = (...args) =>
    execFileSync("/usr/bin/git", ["-c", "core.hooksPath=/dev/null", ...args], {
      cwd: root,
      env: {
        PATH: "/usr/bin:/bin",
        GIT_CONFIG_NOSYSTEM: "1",
        HOME: root,
        GIT_AUTHOR_NAME: "Example",
        GIT_AUTHOR_EMAIL: "example@example.invalid",
        GIT_COMMITTER_NAME: "Example",
        GIT_COMMITTER_EMAIL: "example@example.invalid",
        GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z",
        GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z",
      },
      encoding: "utf8",
    }).trim();
  const dispose = () => rmSync(root, { recursive: true, force: true });
  const commit = (message, code) => {
    writeFileSync(join(root, "src/markers.ts"), code + "\n");
    git("add", "src");
    git("commit", "-qm", message);
    return git("rev-parse", "HEAD");
  };
  try {
    git("init", "--template=", "-qb", "main");
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src/before.ts"), "rename();\n");
    const base = commit(
      "original",
      "source();\nanalysis();\nfunction start() { joint(); }\nmultiple();\nstable();",
    );
    renameSync(join(root, "src/before.ts"), join(root, "src/after.ts"));
    const head = commit("candidate", "analysis();\nfunction end() { joint(); }\nstable();");
    return { root, base, head, git, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
