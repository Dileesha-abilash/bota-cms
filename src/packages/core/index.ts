export interface BotaRegistry {}

type Functions<T extends string[], Roles extends string[]> = {
  name: string;
  method?: Methods[];
  table: T;
  roles: Roles;
};

type Methods = "read" | "create" | "update" | "delete";

type Config<Tables extends string[], Roles extends string[]> = {
  tables: Tables;
  methods: Methods;
  role: Roles;
  functions: Functions<Tables, Roles>;
};
export function defineBota<
  T extends BotaRegistry,
  Tables extends string[],
  Roles extends string[],
  Functions extends string[],
>(config: Config<Tables, Roles>, define: T) {
  function fn() {}
  function api(config: { table: string }) {}
  return { api: api };
}
