export interface BotaRegistry { }
export interface BotaRequest {
  body: unknown;
  role: {
    role: string;
    [key: string]: unknown;
  };
  optional?: unknown;
}
type Method = "read" | "create" | "update" | "delete";

export type FunctionConfig<
  Tables extends readonly string[],
  Roles extends readonly string[],
> = {
  name: string;
  methods?: Method[];
  tables: Tables[number][];
  roles?: Roles[number][];
};

type Config<
  Tables extends readonly string[],
  Roles extends readonly string[],
> = {
  tables: Tables;
  methods: Method[];
  roles: Roles;
  functions?: FunctionConfig<Tables, Roles>[];
  defaultRole: Roles[number];
};
function getPath(object: unknown, path: string[]): unknown {
  let current = object;

  for (const key of path) {
    if (
      typeof current !== "object" ||
      current === null ||
      !Object.hasOwn(current, key)
    ) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[key];
  }

  return current;
}
export function defineBota<
  T extends BotaRegistry,
  const Tables extends readonly string[],
  const Roles extends readonly string[],
>(config: Config<Tables, Roles>, define: T) {
  function resolveWithFallback(
    table: string,
    method: string,
    role: string,
    lifecycleFunction: string,
    customFunction?: string,
  ) {

    const paths: string[][] = [];

    function addPaths(customFunction?: string) {
      const suffix = customFunction
        ? [customFunction, lifecycleFunction]
        : [lifecycleFunction];

      // Role level
      paths.push([table, method, role, ...suffix]);

      // Default role level
      if (role !== config.defaultRole) {
        paths.push([table, method, config.defaultRole, ...suffix]);
      }

      // Method level
      paths.push([table, method, ...suffix]);

      // Table level
      paths.push([table, ...suffix]);

      // Global level
      paths.push([...suffix]);
    }

    if (customFunction) {
      addPaths(customFunction);
    }

    addPaths();

    for (const path of paths) {
      const resolved = getByPath(define, path);

      if (typeof resolved === "function") {
        return resolved;
      }
    }
    throw Error(`Unable to resolve the function : ${lifecycleFunction}`)


    function getByPath(
      object: unknown,
      path: string[],
    ): unknown {
      let current = object;

      for (const key of path) {
        if (
          current === null ||
          typeof current !== "object" ||
          !Object.prototype.hasOwnProperty.call(current, key)
        ) {
          return undefined;
        }

        current = (current as Record<string, unknown>)[key];
      }

      return current;
    }
  } function api(requestConfig: {
    table: string;
    method: string;
    request: BotaRequest;
    customFunction?: string;
  }) {
    const validation = resolveWithFallback(
      requestConfig.table,
      requestConfig.method,
      requestConfig.request.role.role,
      "validation",
      requestConfig.customFunction,
    );
    const handler = resolveWithFallback(
      requestConfig.table,
      requestConfig.method,
      requestConfig.request.role.role,
      "handler",
      requestConfig.customFunction,
    );
    const onSuccess = resolveWithFallback(
      requestConfig.table,
      requestConfig.method,
      requestConfig.request.role.role,
      "onSuccess",
      requestConfig.customFunction,
    );
    const onError = resolveWithFallback(
      requestConfig.table,
      requestConfig.method,
      requestConfig.request.role.role,
      "onError",
      requestConfig.customFunction,
    );

    return { validation, handler, onSuccess, onError };
  }


  function types(path: string) {

  }

  return { api, config: define, };
}