import { is } from "drizzle-orm";
import { SQLiteTable, type AnySQLiteTable } from "drizzle-orm/sqlite-core";

export type TableNames<S> = {
  [K in keyof S]-?: S[K] extends AnySQLiteTable ? K : never;
}[keyof S] &
  string;

type Names<T extends string> = readonly (T | readonly T[])[];
type Members<A extends readonly unknown[]> = A[number] extends infer V
  ? V extends readonly string[]
    ? V[number]
    : V
  : never;

export type TableSelection<All extends string, Active extends All = All> = readonly Active[] & {
  /** Clear the selection while preserving every schema key for include(). */
  excludeAll(): TableSelection<All, never>;
  include<const A extends Names<All>>(
    ...names: A
  ): TableSelection<All, Active | (Members<A> & All)>;
  exclude<const A extends Names<All>>(
    ...names: A
  ): TableSelection<All, Exclude<Active, Members<A>>>;
};

/** Immutable array of schema export keys. Only SQLite tables participate. */
export function defineBotaTables<const S extends Record<string, unknown>>(
  schema: S,
): TableSelection<TableNames<S>> {
  const all = Object.keys(schema).filter((name) => is(schema[name], SQLiteTable));
  function select(active: string[]): TableSelection<string> {
    function change(names: Names<string>, add: boolean) {
      const next = new Set(active);
      for (const name of names.flat()) {
        if (!all.includes(name)) throw Error("Unknown SQLite table: " + name);
        if (add) next.add(name);
        else next.delete(name);
      }
      return select([...next]);
    }
    return Object.freeze(
      Object.defineProperties(active, {
        excludeAll: { value: () => select([]) },
        include: { value: (...names: Names<string>) => change(names, true) },
        exclude: { value: (...names: Names<string>) => change(names, false) },
      }),
    ) as TableSelection<string>;
  }
  return select(all) as TableSelection<TableNames<S>>;
}
