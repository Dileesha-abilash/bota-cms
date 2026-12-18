import { is } from "drizzle-orm";
import type { LibSQLDatabase } from "drizzle-orm/libsql";
import {
  SQLiteTable,
  type AnySQLiteTable,
  type SQLiteInsertValue,
  type SQLiteUpdateSetSource,
} from "drizzle-orm/sqlite-core";

// Accept only the operations Bota calls. Keep the original db instance intact.
export type DrizzleCrud = Pick<
  LibSQLDatabase<any>,
  "select" | "insert" | "update" | "delete"
>;

function createTableHandlers<TTable extends AnySQLiteTable>(
  db: DrizzleCrud,
  table: TTable,
) {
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

type TableHandlers<TTable extends AnySQLiteTable> =
  ReturnType<typeof createTableHandlers<TTable>>;

type Method = keyof TableHandlers<AnySQLiteTable>;

type TableNames<TSchema> = {
  [K in keyof TSchema]-?: TSchema[K] extends AnySQLiteTable ? K : never;
}[keyof TSchema] & string;

type BotaPath<TSchema, TMethods extends readonly Method[]> =
  `${TableNames<TSchema>}.${TMethods[number]}`;

type PathHandler<TSchema, TPath extends string> =
  TPath extends `${infer Name extends keyof TSchema & string}.${infer Op extends Method}`
    ? TableHandlers<Extract<TSchema[Name], AnySQLiteTable>>[Op]
    : never;

export function defineBotaFunctions<
  TDatabase extends DrizzleCrud,
  const TSchema extends Record<string, unknown>,
  const TMethods extends readonly Method[],
>(db: TDatabase, schema: TSchema, methods: TMethods) {
  const allowedMethods = new Set<string>(methods);

  type EnabledTable<M extends Method> =
    M extends TMethods[number] ? TableNames<TSchema> : never;

  type Table<N extends TableNames<TSchema>> = Extract<TSchema[N], AnySQLiteTable>;

  // Both entry points use the same runtime checks, including calls from JS.
  function resolve<N extends TableNames<TSchema>>(
    tableName: N,
    methodName: string,
  ): TableHandlers<Table<N>> {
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
    return createTableHandlers(db, table as Table<N>);
  }

  function defaultCreate<N extends EnabledTable<"create">>(
    table: N,
    values: SQLiteInsertValue<Table<N>>,
  ) {
    return resolve(table, "create").create(values);
  }

  function defaultRead<N extends EnabledTable<"read">>(table: N) {
    return resolve(table, "read").read();
  }

  /** Chain .where(...) before awaiting to restrict the update. */
  function defaultUpdate<N extends EnabledTable<"update">>(
    table: N,
    values: SQLiteUpdateSetSource<Table<N>>,
  ) {
    return resolve(table, "update").update(values);
  }

  /** Chain .where(...) before awaiting to restrict the deletion. */
  function defaultDelete<N extends EnabledTable<"delete">>(table: N) {
    return resolve(table, "delete").delete();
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
    const handlers = resolve(tableName as TableNames<TSchema>, methodName);
    switch (methodName) {
      case "create":
      case "read":
      case "update":
      case "delete":
        // The runtime checks above establish the table and operation for TPath.
        return handlers[methodName] as PathHandler<TSchema, TPath>;
      default:
        throw new Error(`Unsupported method: ${methodName}`);
    }
  }

  return {
    defaultHandler,
    defaultCreate,
    defaultRead,
    defaultUpdate,
    defaultDelete,
  };
}
