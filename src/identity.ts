import { createHash } from "node:crypto";
import { z } from "zod";

export function requireThat(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** Minimal canonical JSON over validated, finite domain values. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value !== null && typeof value === "object") {
    const pairs = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : Number(a > b)));
    return "{" + pairs.map(([k, v]) => JSON.stringify(k) + ":" + canonical(v)).join(",") + "}";
  }
  const encoded = JSON.stringify(value);
  requireThat(
    (encoded !== undefined && encoded !== "null") || value === null,
    "Invalid canonical value",
  );
  return encoded;
}
export function sha(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}
export function digest(data: unknown): string {
  return sha(canonical(data));
}
export const hash = z.string().regex(/^[0-9a-f]{64}$/u);
export const commit = z.string().regex(/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u);
export const id = z
  .string()
  .max(120)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u);
export const relativePath = z
  .string()
  .max(240)
  .refine(
    (p) => p.split("/").every((segment) => id.safeParse(segment).success),
    "Unsupported relative path",
  );
export const count = z.int().nonnegative();
export function unique(items: readonly string[]): boolean {
  return new Set(items).size === items.length;
}
export function lexical(a: string, b: string) {
  return a < b ? -1 : Number(a > b);
}
export function sameSet(left: string[], right: string[]): boolean {
  return (
    unique(left) &&
    unique(right) &&
    digest(left.toSorted(lexical)) === digest(right.toSorted(lexical))
  );
}
