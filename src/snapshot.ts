import { lstat, mkdir, realpath, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import { commit, count, digest, hash, id, relativePath, requireThat, sha } from "./identity.js";
import { execute } from "./process.js";
import type { Policy } from "./policy.js";

const entry = z.strictObject({
  path: relativePath,
  mode: z.enum(["100644", "100755"]),
  oid: commit,
  bytes: count.max(1_000_000),
  hash,
});
export const sourceSchema = z.strictObject({
  repository: id,
  commit,
  fingerprint: hash,
  files: z.array(entry).min(1).max(256),
  excluded: z.array(relativePath).max(128),
});
export type Source = z.infer<typeof sourceSchema>;
export interface Snapshot {
  identity: Source;
  blobs: ReadonlyMap<string, Buffer>;
}

async function git(root: string, args: string[], signal?: AbortSignal, input?: string) {
  const run = await execute(
    "/usr/bin/git",
    ["--no-replace-objects", "--no-pager", "-c", "core.hooksPath=/dev/null", ...args],
    {
      cwd: root,
      env: {
        PATH: "/usr/bin:/bin",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_TERMINAL_PROMPT: "0",
        GIT_ALLOW_PROTOCOL: "",
        GIT_NO_LAZY_FETCH: "1",
        GIT_OPTIONAL_LOCKS: "0",
      },
      timeout: 10000,
      limit: 10_000_000,
      signal,
      input,
    },
  );
  requireThat(run.code === 0, "Cannot read committed Git objects");
  return run.stdout;
}
function inventory(listing: Buffer, policy: Policy) {
  const excluded: string[] = [];
  const items = [];
  let total = 0;
  for (const row of new TextDecoder("utf8", { fatal: true })
    .decode(listing)
    .split("\0")
    .slice(0, -1)) {
    const match = /^(100644|100755) blob ([a-f0-9]+) +(\d+)\t(.+)$/u.exec(row);
    requireThat(match, "Unsupported Git entry");
    const path = match[4]!;
    if (!path.startsWith(policy.scope + "/")) continue;
    relativePath.parse(path);
    if (policy.exclude.includes(path)) {
      excluded.push(path);
      continue;
    }
    const bytes = Number(match[3]);
    total += bytes;
    requireThat(
      path.endsWith(".ts") && bytes > 0 && bytes <= 1_000_000 && total <= 8_000_000,
      "Unsupported source type or size",
    );
    items.push({ path, mode: match[1], oid: match[2]!, bytes });
  }
  requireThat(items.length > 0 && items.length <= 256, "Inventory outside supported bounds");
  return { items, excluded };
}
function readBlob(data: Buffer) {
  const content = new TextDecoder("utf8", { fatal: true }).decode(data);
  requireThat(
    !content.includes("\0") && !content.startsWith("version https://git-lfs.github.com/spec/"),
    "Binary or LFS source",
  );
  return sha(data);
}
/** Only immutable Git objects enter the workspace. No checkout or attributes filters. */
export async function snapshot(
  directory: string,
  revision: string,
  policy: Policy,
  signal?: AbortSignal,
): Promise<Snapshot> {
  const root = await realpath(directory);
  requireThat((await lstat(join(root, ".git"))).isDirectory(), "A local Git root is required");
  commit.parse(revision);
  const resolved = await git(root, ["rev-parse", "--verify", revision + "^{commit}"], signal);
  requireThat(resolved.toString().trim() === revision, "Expected exact commit");
  const { items, excluded } = inventory(
    await git(root, ["ls-tree", "-rlz", revision], signal),
    policy,
  );
  const batch = await git(
    root,
    ["cat-file", "--batch"],
    signal,
    items.map((f) => f.oid + "\n").join(""),
  );
  const blobs = new Map<string, Buffer>();
  let cursor = 0;
  const files = items.map((f) => {
    const header = Buffer.from(f.oid + " blob " + f.bytes + "\n");
    requireThat(
      batch.subarray(cursor, cursor + header.length).equals(header),
      "Blob identity mismatch",
    );
    cursor += header.length;
    const data = batch.subarray(cursor, cursor + f.bytes);
    cursor += f.bytes;
    requireThat(batch[cursor++] === 10, "Incomplete blob");
    blobs.set(f.path, data);
    return entry.parse({ ...f, hash: readBlob(data) });
  });
  requireThat(cursor === batch.length, "Unexpected Git data");
  return {
    identity: {
      repository: policy.repository,
      commit: revision,
      files,
      excluded,
      fingerprint: digest(files),
    },
    blobs,
  };
}
export async function materialize(source: Snapshot, dir: string) {
  // Finish each exclusive write before starting the next or cleaning up on failure.
  await Array.fromAsync(source.identity.files, async (file) => {
    const blob = source.blobs.get(file.path);
    requireThat(blob && sha(blob) === file.hash, "Source changed");
    const path = join(dir, relativePath.parse(file.path));
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, blob, { flag: "wx", mode: 0o400 });
  });
}
/** Exact, unique content movement only. */
export function renamed(path: string, base: Source, head: Source): string | undefined {
  if (head.files.some((f) => f.path === path)) return path;
  const anchor = base.files.find((f) => f.path === path);
  const old = base.files.filter((f) => f.hash === anchor?.hash);
  const next = head.files.filter((f) => f.hash === anchor?.hash);
  if (old.length === 1 && next.length === 1 && !base.files.some((f) => f.path === next[0]!.path))
    return next[0]!.path;
  return undefined;
}
