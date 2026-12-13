import { constants } from "node:fs";
import { open, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { ZodError } from "zod";
import { canonical, digest, requireThat } from "./identity.js";
import { hasRequiredRules, parseRules, policySchema, validateMigrations } from "./policy.js";
import { compare, prepare, type Request } from "./compare.js";
import { investigate, task } from "./agent.js";
import { replay, verify, type ClosureRecord } from "./record.js";

const help = `ScanParity compares security findings across two commits and two Semgrep configurations.

  scanparity digest --file FILE
  scanparity validate CONFIG
  scanparity compare INPUTS [--full] [--receipt FILE] [PROOF] [--out NEW_FILE] [--markdown]
  scanparity replay --record FILE [--markdown]
  scanparity verify INPUTS PROOF
  scanparity task PROOF
  scanparity investigate INPUTS PROOF --proposal FILE [--out NEW_FILE] [--markdown]

CONFIG  --policy FILE --original FILE --candidate FILE
INPUTS  CONFIG --repo DIR --base SHA --head SHA --scanner FILE [--candidate-scanner FILE]
PROOF   --record FILE --expected ID (use a separately trusted record ID)

Exit 0 means success or ready for human review. Exit 2 means blocked, reassessment or replay only.
Exit 1 indicates an error. Exit 130 indicates interruption.`;
const string = { type: "string" } as const;
const boolean = { type: "boolean" } as const;
const configOptions = { policy: string, original: string, candidate: string };
const inputOptions = {
  ...configOptions,
  repo: string,
  base: string,
  head: string,
  scanner: string,
  "candidate-scanner": string,
};
const proofOptions = { record: string, expected: string };
const outputOptions = { out: string, markdown: boolean };
const commands = {
  digest: { file: string },
  validate: configOptions,
  compare: { ...inputOptions, ...proofOptions, ...outputOptions, receipt: string, full: boolean },
  replay: { record: string, markdown: boolean },
  verify: { ...inputOptions, ...proofOptions },
  task: proofOptions,
  investigate: { ...inputOptions, ...proofOptions, ...outputOptions, proposal: string },
};
type Command = keyof typeof commands;
const options = { ...commands.compare, ...commands.investigate, ...commands.digest };
type Flags = Partial<Record<keyof typeof options, string | boolean>>;
function parseFlags(command: Command, args: string[]): Flags {
  const { values, tokens } = parseArgs({
    args,
    options,
    allowPositionals: false,
    strict: true,
    tokens: true,
  });
  const provided = tokens.filter((token) => token.kind === "option");
  requireThat(
    provided.every((token) => Object.hasOwn(commands[command], token.name)),
    "Option unavailable for this command",
  );
  requireThat(provided.length === Object.keys(values).length, "Duplicate option");
  requireThat(
    provided.every((token) => token.value !== ""),
    "Empty option value",
  );
  return values;
}
function need(flags: Flags, key: keyof Flags) {
  const value = flags[key];
  requireThat(typeof value === "string" && value.length > 0, "Missing --" + key);
  return value;
}
export async function readJson(path: string) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    requireThat(stat.isFile() && stat.size <= 16000000, "Invalid input file");
    const buffer = Buffer.alloc(stat.size + 1);
    const { bytesRead } = await handle.read(buffer);
    requireThat(bytesRead === stat.size, "Input changed");
    return JSON.parse(
      new TextDecoder("utf8", { fatal: true }).decode(buffer.subarray(0, bytesRead)),
    ) as unknown;
  } finally {
    await handle.close();
  }
}
async function config(flags: Flags) {
  const policy = policySchema.parse(await readJson(need(flags, "policy")));
  const original = parseRules(await readJson(need(flags, "original")), policy.original);
  const candidate = parseRules(await readJson(need(flags, "candidate")), policy.candidate);
  return { policy, original, candidate };
}
async function validateConfig(flags: Flags) {
  const { policy, original, candidate } = await config(flags);
  const before = original.rules.map((rule) => rule.id);
  const after = candidate.rules.map((rule) => rule.id);
  validateMigrations(policy, before, after);
  requireThat(hasRequiredRules(policy, before, "original"), "Missing required original rule");
  requireThat(hasRequiredRules(policy, after, "candidate"), "Missing required candidate rule");
  return response({ policy: digest(policy) });
}
async function request(flags: Flags): Promise<Request> {
  return {
    ...(await config(flags)),
    repository: need(flags, "repo"),
    base: need(flags, "base"),
    head: need(flags, "head"),
    scanner: need(flags, "scanner"),
    candidateScanner: flags["candidate-scanner"] ? need(flags, "candidate-scanner") : undefined,
  };
}
async function artifact(flags: Flags) {
  return { record: await readJson(need(flags, "record")), expected: need(flags, "expected") };
}
export function markdown(record: ClosureRecord) {
  const { decision } = record;
  return [
    "# ScanParity · " + decision.verdict,
    "",
    "Record " + record.id,
    "",
    "| Rule | A | B | C | D | Attribution | Recommendation |",
    "|---|---|---|---|---|---|---|",
    ...decision.results.map(
      (r) => "| " + [r.rule, ...r.observations, r.attribution, r.recommendation].join(" | ") + " |",
    ),
    "",
    "Regression evidence " + decision.regression + ". Human review pending.",
  ].join("\n");
}
function response(data: unknown, success = true) {
  return { output: canonical(data), code: success ? 0 : 2 };
}
async function collect(command: string, flags: Flags, req: Request, signal?: AbortSignal) {
  if (command === "investigate") {
    const proposal = await readJson(need(flags, "proposal"));
    return investigate(req, await artifact(flags), async () => proposal, signal);
  }
  const prior = flags.record || flags.expected ? await artifact(flags) : undefined;
  const receipt = flags.receipt ? await readJson(need(flags, "receipt")) : undefined;
  return compare(req, { receipt, prior, full: flags.full === true, signal });
}
async function dispatch(command: Command, flags: Flags, signal?: AbortSignal) {
  if (command === "digest")
    return response({ digest: digest(await readJson(need(flags, "file"))) });
  if (command === "validate") return validateConfig(flags);
  if (command === "task") return response(task(await artifact(flags)));
  if (command === "replay") {
    const record = replay(await readJson(need(flags, "record")));
    return { output: flags.markdown ? markdown(record) : canonical(record.decision), code: 2 };
  }
  const req = await request(flags);
  if (command === "verify") {
    const status = verify(await artifact(flags), (await prepare(req, signal)).inputs);
    return response(status, status.verdict === "REVIEW");
  }
  const { record, executions, reused } = await collect(command, flags, req, signal);
  const text = canonical(record);
  requireThat(Buffer.byteLength(text) <= 16000000, "Record exceeds size limit");
  if (flags.out) await writeFile(need(flags, "out"), text, { mode: 0o600, flag: "wx" });
  const output = flags.markdown ? markdown(record) : canonical({ executions, reused, record });
  return { output, code: record.decision.verdict === "REVIEW" ? 0 : 2 };
}
export async function commandLine(args: string[], signal?: AbortSignal) {
  try {
    const [name, ...rest] = args;
    if (!name || name === "--help") return { output: help, code: name ? 0 : 1 };
    requireThat(Object.hasOwn(commands, name), "Unknown command");
    const command = name as Command;
    return await dispatch(command, parseFlags(command, rest), signal);
  } catch (error) {
    if (error instanceof ZodError)
      return {
        code: 1,
        output:
          "Invalid data at " +
          error.issues[0]?.path.map((k) => String(k).replaceAll(/[^a-zA-Z0-9_-]/gu, "")).join("."),
      };
    const detail =
      error instanceof Error && !Object.hasOwn(error, "code") && !(error instanceof SyntaxError)
        ? error.message
        : "Check arguments, files and permissions";
    return { code: 1, output: "ScanParity failed. " + detail };
  }
}
