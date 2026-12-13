import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requireThat } from "./identity.js";

export async function temporary<T>(use: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "scanparity-"));
  try {
    return await use(dir);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 2 });
  }
}

interface Command {
  cwd: string;
  env: NodeJS.ProcessEnv;
  timeout: number;
  signal?: AbortSignal;
  input?: string;
  argv0?: string;
  limit?: number;
}
export class ProcessFailure extends Error {}
/** Do not pass caller environment or shell syntax to scanner and Git children. */
export function execute(
  program: string,
  args: string[],
  options: Command,
): Promise<{ stdout: Buffer; stderr: Buffer; code: number | null }> {
  const { cwd, env, signal, timeout, input, limit = 4_000_000 } = options;
  requireThat(!signal?.aborted && timeout > 0, "Execution cancelled");
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      cwd,
      env,
      argv0: options.argv0,
      detached: true,
      stdio: "pipe",
    });
    const out: Buffer[] = [],
      err: Buffer[] = [];
    let bytes = 0;
    let failure: ProcessFailure | undefined;
    function stop(reason: string) {
      if (failure) return;
      failure = new ProcessFailure(reason);
      if (child.pid) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ESRCH")
            failure = new ProcessFailure("Cleanup failed", { cause: error });
        }
      }
    }
    const cancel = () => stop("Cancelled");
    const timer = setTimeout(() => stop("Timeout"), timeout);
    signal?.addEventListener("abort", cancel, { once: true });
    function consume(list: Buffer[], chunk: Buffer) {
      bytes += chunk.length;
      if (bytes > limit) stop("Output limit");
      else list.push(chunk);
    }
    child.stdout.on("data", (chunk) => consume(out, chunk));
    child.stderr.on("data", (chunk) => consume(err, chunk));
    child.on("error", () => stop("Cannot start process"));
    child.stdin.on("error", () => stop("Input failed"));
    child.stdin.end(input);
    child.on("close", (code) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      if (failure) reject(failure);
      else resolve({ stdout: Buffer.concat(out), stderr: Buffer.concat(err), code });
    });
  });
}
