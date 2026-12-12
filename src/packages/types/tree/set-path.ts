import type { TypeTree } from "./type-tree";

export function setPath(obj: TypeTree, keys: string[], value: string) {
  const last = keys.at(-1);

  if (last === undefined) return;

  let current = obj;

  for (const key of keys.slice(0, -1)) {
    let next = current[key];

    if (next === undefined) {
      next = {};
      current[key] = next;
    }

    if (typeof next !== "object") {
      throw new Error(`Invalid configuration path: ${keys.join(".")}`);
    }

    current = next;
  }

  current[last] = value;
}