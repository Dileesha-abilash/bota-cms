export interface BotaRegistry {}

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
  functions: FunctionConfig<Tables, Roles>[];
};

export function defineBota<
  T extends BotaRegistry,
  const Tables extends readonly string[],
  const Roles extends readonly string[],
>(
  config: Config<Tables, Roles>,
  define: T,
) {
  function api(config: { table: string }) {}

  return { api };
}