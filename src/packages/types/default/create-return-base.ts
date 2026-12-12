import { functionConfig } from "./system-functions";
import type { TypeTree } from "../tree/type-tree";

function createEmptySystemFunc(): TypeTree {
  return Object.fromEntries(functionConfig.map((item) => [item.name, {}]));
}
export function createReturnsBase(tables: string[], operations: string[]) {
  return {
    ...createEmptySystemFunc(),

    ...Object.fromEntries(
      tables.map((table) => [
        table,
        {
          ...createEmptySystemFunc(),

          ...Object.fromEntries(
            operations.map((operation) => [operation, createEmptySystemFunc()]),
          ),
        },
      ]),
    ),
  };
}
