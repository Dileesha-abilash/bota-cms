import { parseSchemaText, type ValidText, type SchemaFromText } from "./schema-text";
import { type as ark } from "arktype";
import { type BuildSchema, createInsertSchema, createUpdateSchema } from "drizzle-orm/arktype";
import type { TableNames } from "./tables";
import { is } from "drizzle-orm";
import type { LibSQLDatabase } from "drizzle-orm/libsql";
import {
  SQLiteTable,
  type AnySQLiteTable,
  type SQLiteInsertValue,
  type SQLiteUpdateSetSource,
} from "drizzle-orm/sqlite-core";

// Accept only the operations Bota calls. Keep the original db instance intact.
export type DrizzleCrud = Pick<LibSQLDatabase<any>, "select" | "insert" | "update" | "delete">;

function createTableHandlers<TTable extends AnySQLiteTable>(db: DrizzleCrud, table: TTable) {
  return {
    create(values: SQLiteInsertValue<TTable>) {
      return db.insert(table).values(values);
    },
    read() {
      return db.select().from(table);
    },
    // Chain .where(...) before execution to limit affected rows.
    update(values: SQLiteUpdateSetSource<TTable>) {
      return db.update(table).set(values);
    },
    delete() {
      return db.delete(table);
    },
  };
}

type TableHandlers<TTable extends AnySQLiteTable> = ReturnType<typeof createTableHandlers<TTable>>;

type Method = keyof TableHandlers<AnySQLiteTable>;

type Validator<T extends AnySQLiteTable, M extends Method> = M extends "create"
  ? BuildSchema<"insert", T["_"]["columns"], undefined>
  : M extends "update"
    ? BuildSchema<"update", T["_"]["columns"], undefined>
    : ark.instantiate<{ "+": "reject" }>;

function validators(table: AnySQLiteTable): Record<Method, () => unknown> {
  return {
    create: () => createInsertSchema(table),
    update: () => createUpdateSchema(table),
    read: () => ark({ "+": "reject" }),
    delete: () => ark({ "+": "reject" }),
  };
}

type Routes<S, M extends Method> = {
  [K in TableNames<S>]: {
    [P in M]: {
      handler: TableHandlers<Extract<S[K], AnySQLiteTable>>[P];
      validation: Validator<Extract<S[K], AnySQLiteTable>, P>;
    };
  };
};

type BotaPath<
  TSchema,
  TMethods extends readonly Method[],
> = `${TableNames<TSchema>}.${TMethods[number]}`;

type PathHandler<
  TSchema,
  TPath extends string,
> = TPath extends `${infer Name extends keyof TSchema & string}.${infer Op extends Method}`
  ? TableHandlers<Extract<TSchema[Name], AnySQLiteTable>>[Op]
  : never;

export function defineBotaFunctions<
  TDatabase extends DrizzleCrud,
  const TSchema extends Record<string, unknown>,
  const TMethods extends readonly Method[],
>(db: TDatabase, schema: TSchema, methods: TMethods) {
  const allowedMethods = new Set<string>(methods);

  type EnabledTable<M extends Method> = M extends TMethods[number] ? TableNames<TSchema> : never;

  type Table<N extends TableNames<TSchema>> = Extract<TSchema[N], AnySQLiteTable>;

  // Both entry points use the same runtime checks, including calls from JS.
  function lookup<N extends TableNames<TSchema>>(tableName: N, methodName: string): Table<N> {
    if (!Object.hasOwn(schema, tableName)) {
      throw new Error(`Unknown table: ${tableName}`);
    }

    const table = schema[tableName];
    if (!is(table, SQLiteTable)) {
      throw new Error(`${tableName} is not a SQLite table`);
    }
    if (!allowedMethods.has(methodName)) {
      throw new Error(`Method "${methodName}" is not enabled`);
    }

    // The runtime check confirms the SQLite table selected by N.
    return table as Table<N>;
  }

  function resolve<N extends TableNames<TSchema>>(name: N, method: string) {
    return createTableHandlers(db, lookup(name, method));
  }

  const cache = new Map<string, unknown>();
  function defaultValidation<const S extends string>(
    definition: S & ValidText<S>,
  ): ark.instantiate<SchemaFromText<S>>;
  function defaultValidation<const D>(definition: ark.validate<D>): ark.instantiate<D>;
  function defaultValidation<N extends TableNames<TSchema>, M extends TMethods[number]>(
    name: N,
    method: M,
  ): Routes<TSchema, TMethods[number]>[N][M]["validation"];
  function defaultValidation(name: unknown, method?: Method): unknown {
    if (arguments.length === 1) {
      if (typeof name === "string" && name.trim().startsWith("{")) {
        if (!name.trim().endsWith("}")) throw Error("Missing closing brace");
        return ark.raw(parseSchemaText(name));
      }
      return ark.raw(name);
    }
    if (typeof name !== "string" || !method) throw Error("Expected table and method");
    const table = lookup(name as TableNames<TSchema>, method);
    const key = JSON.stringify([name, method]);
    if (!cache.has(key)) cache.set(key, validators(table)[method]());
    return cache.get(key);
  }

  /** Bind the table once and reuse the returned insert function. */
  function defaultCreate<N extends EnabledTable<"create">>(table: N) {
    return resolve(table, "create").create;
  }

  function defaultRead<N extends EnabledTable<"read">>(table: N) {
    return resolve(table, "read").read;
  }

  /** Chain .where(...) before awaiting to restrict the update. */
  function defaultUpdate<N extends EnabledTable<"update">>(table: N) {
    return resolve(table, "update").update;
  }

  /** Chain .where(...) before awaiting to restrict the deletion. */
  function defaultDelete<N extends EnabledTable<"delete">>(table: N) {
    return resolve(table, "delete").delete;
  }

  /** Resolve a path such as "users.create" to a callable handler. */
  function defaultHandler<TPath extends BotaPath<TSchema, TMethods>>(
    path: TPath,
  ): PathHandler<TSchema, TPath> {
    const parts = path.split(".");
    const [tableName, methodName] = parts;

    if (parts.length !== 2 || !tableName || !methodName) {
      throw new Error(`Invalid path: ${path}`);
    }
    // split() widens the table segment to string. resolve checks it at runtime.
    if (!allowedMethods.has(methodName)) throw Error("Disabled method: " + methodName);
    // Dispatch through the same four factories that callers can use directly.
    const factories = {
      create: defaultCreate,
      read: defaultRead,
      update: defaultUpdate,
      delete: defaultDelete,
    };
    if (!Object.hasOwn(factories, methodName)) throw Error("Unsupported method: " + methodName);
    return (factories[methodName as Method] as (name: string) => unknown)(tableName) as PathHandler<
      TSchema,
      TPath
    >;
  }

  function mark<K extends Method | "handler" | "validation", F extends Function>(
    kind: K,
    factory: F,
  ) {
    // The routes field is type-only. The generator reads it through TypeScript.
    return Object.assign(factory, { __botaKind: kind }) as F & {
      readonly __botaKind: K;
      readonly __botaRoutes?: Routes<TSchema, TMethods[number]>;
      readonly __botaSchema?: TSchema;
    };
  }

  return {
    defaultHandler: mark("handler", defaultHandler),
    defaultCreate: mark("create", defaultCreate),
    defaultRead: mark("read", defaultRead),
    defaultUpdate: mark("update", defaultUpdate),
    defaultDelete: mark("delete", defaultDelete),
    defaultValidation: mark("validation", defaultValidation),
  };
}
