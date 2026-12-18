import type { Type } from "arktype";

export type ResolvedValidationTree = Record<
  string, // Table
  Record<
    string, // Method
    Record<
      string, // Role
      Record<
        string, // Default validation or custom function
        Type | undefined
      >
    >
  >
>;