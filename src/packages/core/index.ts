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
  functions?: readonly FunctionConfig<Tables, Roles>[];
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

type FunctionName<F, B, M, R> = F extends {
  name: infer N extends string;
  tables: readonly (infer Table)[];
  methods?: readonly (infer Op)[];
  roles?: readonly (infer Role)[];
}
  ? B extends Table
    ? M extends Op
      ? R extends Role
        ? N
        : never
      : never
    : never
  : never;

// Generic constraints permit extra object keys. Reject misplaced custom names
// without adding them to the editor's completion list.
type CheckPlacement<T, Shape, Names extends string> = {
  [
    K in keyof T as K extends keyof Shape
      ? K extends "handler" | "validation" | "onSuccess" | "onError"
        ? never
        : K
      : K extends Names
        ? K
        : never
  ]: K extends keyof Shape ? CheckPlacement<T[K], NonNullable<Shape[K]>, Names> : never;
};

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
  : H extends "validation"
    ? F extends { readonly infer: unknown; readonly "~standard": unknown }
      ? (request: BotaRequest) => F
      : F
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
  const Functions extends readonly FunctionConfig<Tables, Roles>[] = [],
>(
  config: Config<Tables, Roles> & { methods: Methods; defaultRole: Default; functions?: Functions },
  define: T &
    (keyof BotaRegistry extends never
      ? unknown
      : CheckPlacement<NoInfer<T>, BotaRegistry, Functions[number]["name"]>),
) {
  function api<
    const B extends Tables[number],
    const M extends Methods[number],
    const R extends string,
    const C extends FunctionName<Functions[number], NoInfer<B>, NoInfer<M>, NoInfer<R>> = never,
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
    const matched = config.functions?.find(
      (f) =>
        f.name === customFunction &&
        f.tables.includes(table) &&
        (!f.methods || f.methods.includes(method)) &&
        (!f.roles || f.roles.includes(role)),
    );
    if (customFunction !== undefined && !matched)
      throw Error("Unknown or disabled custom function: " + customFunction);
    const paths = fallbackPaths(
      [table, method, role],
      config.defaultRole,
      customFunction,
      matched?.methods !== undefined,
    );
    function resolve(hook: string) {
      for (const path of paths) {
        const fn = getPath(define, [...path, hook]);
        if (typeof fn !== "function") continue;
        // ArkType's infer property exists only in TypeScript. Use the
        // Standard Schema vendor at runtime and keep validation(request) stable.
        if (hook === "validation" && Reflect.get(fn, "~standard")?.vendor === "arktype")
          return (_request: BotaRequest) => fn;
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

  return { api, define, options: config };
}
