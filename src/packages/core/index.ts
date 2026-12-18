import { fallbackPaths } from "./fallback";
import type { Method } from "./types/Method";

export interface BotaRegistry {}
export interface BotaRequest {
  body: unknown;
  role: {
    role: string;
    [key: string]: unknown;
  };
  optional?: unknown;
}
export type FunctionConfig<Tables extends readonly string[], Roles extends readonly string[]> = {
  name: string;
  methods?: readonly Method[];
  tables: readonly Tables[number][];
  roles?: readonly Roles[number][];
};

type Config<Tables extends readonly string[], Roles extends readonly string[]> = {
  tables: Tables;
  methods: readonly Method[];
  roles: Roles;
  functions?: FunctionConfig<Tables, Roles>[];
  defaultRole: Roles[number];
};
function getPath(object: unknown, path: string[]): unknown {
  let current = object;

  for (const key of path) {
    if (typeof current !== "object" || current === null || !Object.hasOwn(current, key)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[key];
  }

  return current;
}

type At<T, K> = K extends keyof T ? T[K] : never;
type HookAt<L, H, C> = [C] extends [never] ? At<L, H> : At<At<L, C>, H>;
type First<A, B> = [A] extends [never] ? B : A;
type FindHook<T, B, M, R, D, H, C, P = At<T, B>, Q = At<P, M>> = First<
  HookAt<At<Q, R>, H, C>,
  First<HookAt<At<Q, D>, H, C>, First<HookAt<Q, H, C>, First<HookAt<P, H, C>, HookAt<T, H, C>>>>
>;
type Bound<F, B, M, H> = F extends { __botaKind: string; __botaRoutes?: infer Routes }
  ? H extends "validation"
    ? (request: BotaRequest) => At<At<At<Routes, B>, M>, H>
    : At<At<At<Routes, B>, M>, H>
  : F;
type Hooks<T, B, M, R, D, C> = {
  [H in "handler" | "validation" | "onSuccess" | "onError"]: First<
    Bound<First<FindHook<T, B, M, R, D, H, C>, FindHook<T, B, M, R, D, H, never>>, B, M, H>,
    undefined
  >;
};

export function defineBota<
  T extends BotaRegistry,
  const Tables extends readonly string[],
  const Roles extends readonly string[],
  const Methods extends readonly Method[],
  const Default extends Roles[number],
>(config: Config<Tables, Roles> & { methods: Methods; defaultRole: Default }, define: T) {
  function api<
    const B extends Tables[number],
    const M extends Methods[number],
    const R extends string,
    const C extends string = never,
  >(options: {
    table: B;
    method: M;
    request: BotaRequest & { role: { role: R } };
    customFunction?: C;
  }): Hooks<T, B, M, R, Default, C> {
    const { table, method, request, customFunction } = options;
    const role = request.role.role;
    if (
      !config.tables.includes(table) ||
      !config.methods.includes(method) ||
      !config.roles.includes(role)
    )
      throw Error("Unknown Bota table, method or role");
    if (
      customFunction !== undefined &&
      !config.functions?.some(
        (f) =>
          f.name === customFunction &&
          f.tables.includes(table) &&
          (!f.methods || f.methods.includes(method)) &&
          (!f.roles || f.roles.includes(role)),
      )
    )
      throw Error("Unknown or disabled custom function: " + customFunction);
    const paths = fallbackPaths([table, method, role], config.defaultRole, customFunction);
    function resolve(hook: string) {
      for (const path of paths) {
        const fn = getPath(define, [...path, hook]);
        if (typeof fn !== "function") continue;
        if (!Object.hasOwn(fn, "__botaKind")) return fn;
        const kind = Reflect.get(fn, "__botaKind");
        if (hook === "validation" && kind === "validation") {
          const schema = fn(table, method);
          return (_request: BotaRequest) => schema;
        }
        if (hook === "handler") {
          if (kind === "handler") return fn(table + "." + method);
          if (kind === method) return fn(table);
        }
        throw Error("Incompatible default " + kind + " for " + [table, method, hook].join("."));
      }
      return undefined;
    }
    const handler = resolve("handler");
    if (!handler) throw Error("Missing Bota handler");
    return {
      handler,
      validation: resolve("validation"),
      onSuccess: resolve("onSuccess"),
      onError: resolve("onError"),
    } as Hooks<T, B, M, R, Default, C>;
  }
  return { api, config: define };
}
