import type { ExtractedFunctionConfig } from "../extract/ExtractedFunctionConfig";
import type { TypeTree } from "../tree/type-tree";

export function populateEmptyTypeBody(
  tables: string[],
  methods: string[],
  roles: string[],
  customFunctions: ExtractedFunctionConfig[],
  lifecycleFunctions: string[]): TypeTree {
  const createLifecycle = (): TypeTree => Object.fromEntries(
    lifecycleFunctions.map(name => [name, {}])
  );

  const body = createLifecycle();

  for (const fn of customFunctions) {
    body[fn.name] = createLifecycle();
  }

  for (const table of tables) {
    const tableBody = createLifecycle();
    for (const fn of customFunctions.filter(fn => fn.tables.includes(table))) {
      tableBody[fn.name] = createLifecycle();
    }

    for (const method of methods) {
      const methodBody = createLifecycle();

      const applicableFunctions = customFunctions.filter(
        fn => fn.tables.includes(table) &&
          (!fn.methods || fn.methods.includes(method))
      );

      // Add custom functions at method level
      for (const fn of applicableFunctions) {
        methodBody[fn.name] = createLifecycle();
      }

      // Add roles and their applicable custom functions
      for (const role of roles) {
        const roleBody = createLifecycle();

        for (const fn of applicableFunctions) {
          if (!fn.roles || fn.roles.includes(role)) {
            roleBody[fn.name] = createLifecycle();
          }
        }

        methodBody[role] = roleBody;
      }

      tableBody[method] = methodBody;
    }

    body[table] = tableBody;
  }

  return body;
}
