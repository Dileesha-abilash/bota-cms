import { type } from "arktype";
import type { Config } from "./config";
import type { Incoming, Methods } from "./types";
import { createResolver } from "./create-resolver";

export function defineBota<
  const Roles extends readonly string[],
  const Tables extends readonly string[],
  const Functions extends readonly string[],
>(
  config: {
    roles: Roles;
    tableNames: Tables;
    functionNames: Functions;
  } & Omit<
    Config<Roles, Tables, Functions>,
    "roles" | "tableNames" | "functionNames"
  >,
) {
  const resolve = createResolver(config as any) as any;

  async function api(
    tableName: Tables[number],
    methodName: Methods,
    functionName: Functions[number],
    incoming: Incoming<Roles[number]>,
  ) {
    const { body, role, params } = incoming;

    // role must be one of the defined roles
    if (!(config.roles as readonly string[]).includes(role)) {
      throw new Error(`unknown role "${role}"`);
    }

    const node = resolve(tableName, methodName, role, functionName);

    let result: unknown;
    try {
      // 1. validate body
      let data: unknown = body;
      if (node.validator) {
        const out = node.validator(body);
        if (out instanceof type.errors) throw new Error(out.summary);
        data = out;
      }

      // 2. handler
      if (!node.handler) throw new Error("no handler found");
      result = await node.handler({ data, params, role });
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      await node.onError?.(err);
      throw err; // always rethrow
    }

    // 3. success hook (outside the try, so its own errors aren't sent to onError)
    await node.onSuccess?.(result);
    return result;
  }

  return { config, api };
}
