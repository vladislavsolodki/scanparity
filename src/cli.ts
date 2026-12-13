#!/usr/bin/env node
import { commandLine } from "./command.js";
const controller = new AbortController();
const cancel = () => controller.abort();
process.once("SIGINT", cancel);
process.once("SIGTERM", cancel);
const result = await commandLine(process.argv.slice(2), controller.signal);
process.off("SIGINT", cancel);
process.off("SIGTERM", cancel);
process.exitCode = controller.signal.aborted ? 130 : result.code;
const stream = result.code === 1 ? process.stderr : process.stdout;
stream.write(result.output + "\n");
