import type { Type } from "arktype";

export type FunctionNodes<FuncationNames extends readonly string[]> = {
  [K in FuncationNames[number]]?: Node;
};

export type Methods = "create" | "update";

export type ReservedKeys = "roles" | "tableNames" | "functionNames";
export type ExcludedReserved<T> = Exclude<T, ReservedKeys>;

export type Join<A extends string, B extends string> = `${A}.${B}`;

export type Paths<T> = {
  [K in keyof T & string]: NonNullable<T[K]> extends object
    ? K | Join<K, Paths<NonNullable<T[K]>>>
    : K;
}[keyof T & string];

// ---------- helpers ----------
export type AnyConfig = {
  roles: readonly string[];
  tableNames: readonly string[];
  functionNames: readonly string[];
};

export type TableOf<C extends AnyConfig> = C["tableNames"][number];
export type RoleOf<C extends AnyConfig> = C["roles"][number];
export type FnNameOf<C extends AnyConfig> = C["functionNames"][number];

// Safely read a key, or `undefined` if it doesn't exist
export type Level<X, K extends PropertyKey> = X extends object
  ? K extends keyof X
    ? X[K]
    : undefined
  : undefined;

// Read one field from a node, else never (plain key lookup, no `infer`)
export type FieldOf<N, K extends Field> = N extends object
  ? K extends keyof N
    ? NonNullable<N[K]>
    : never
  : never;

// A if A is not never, otherwise B
export type Or<A, B> = [A] extends [never] ? B : A;

export type OrUndefined<X> = [X] extends [never] ? undefined : X;

// ---------- type-level resolution ----------
// role -> method -> table -> global, resolved per field
export type ResolveField<
  C,
  T extends string,
  M extends Methods,
  R extends string,
  F extends string,
  K extends Field,
> = Or<
  FieldOf<Level<Level<Level<Level<C, T>, M>, R>, F>, K>, // role
  Or<
    FieldOf<Level<Level<Level<C, T>, M>, F>, K>, // method
    Or<
      FieldOf<Level<Level<C, T>, F>, K>, // table
      FieldOf<Level<C, F>, K> // global
    >
  >
>;

// ---------- stage argument types ----------
// raw input the validator accepts (unknown if no validator resolved)
export type ValidatorInput<V> = [V] extends [never]
  ? unknown
  : V extends { inferIn: infer I }
    ? I
    : unknown;

// validated output of the validator (unknown if no validator resolved)
export type ValidatorOutput<V> = [V] extends [never]
  ? unknown
  : V extends { infer: infer O }
    ? O
    : unknown;

// what auth returns (undefined if no auth resolved)
export type AuthOutput<A> = [A] extends [never]
  ? undefined
  : A extends (...a: never[]) => infer Ret
    ? Awaited<Ret>
    : undefined;

export type MaybePromise<T> = T | Promise<T>;

// auth must return the roles the caller has, plus anything else you want
export type AuthResult<Role extends string = string> = {
  role: readonly Role[];
} & Record<string, unknown>;

export type AuthFn = (args: {
  data: never;
  request: never;
}) => MaybePromise<AuthResult>;

// role level only allows a handler
export type RoleNode = Pick<Node, "handler">;
export type RoleFunctionNodes<F extends readonly string[]> = {
  [K in F[number]]?: RoleNode;
};

// validator/auth resolve WITHOUT the role level: method -> table -> global
export type ResolveBase<
  C,
  T extends string,
  M extends Methods,
  F extends string,
  K extends Field,
> = Or<
  FieldOf<Level<Level<Level<C, T>, M>, F>, K>,
  Or<FieldOf<Level<Level<C, T>, F>, K>, FieldOf<Level<C, F>, K>>
>;

export type Fn = (...args: never[]) => unknown;

export type Incoming<Role extends string = string> = {
  body: object;
  role: Role;
  params?: object; // pagination, search, queries... not always present
};

export type Node = {
  validator?: Type; // validates `body`
  handler?: Fn; // ({ data, params, role }) => out
  onSuccess?: Fn; // (handlerOut) => void
  onError?: Fn; // (error: Error) => void
};

export type Field = keyof Node;

// remove: AuthFn, AuthResult, AuthOutput, MaybePromise, RoleNode,
//         RoleFunctionNodes, ResolveBase

export type ResolvedNode<
  C,
  T extends string,
  M extends Methods,
  R extends string,
  F extends string,
> = {
  [K in Field]: OrUndefined<ResolveField<C, T, M, R, F, K>>;
};

// ---------- stage argument types ----------
type HandlerOut<H> = [H] extends [never]
  ? unknown
  : H extends (...a: never[]) => infer Ret
    ? Awaited<Ret>
    : unknown;

//   validator -> raw body
//   handler   -> { data: validated body, params, role }
//   onSuccess -> what the handler returned
//   onError   -> Error
export type ReturnOf<
  C,
  T extends string,
  M extends Methods,
  R extends string,
  F extends string,
  S extends Field,
> = S extends "validator"
  ? ValidatorInput<ResolveField<C, T, M, R, F, "validator">>
  : S extends "handler"
    ? {
        data: ValidatorOutput<ResolveField<C, T, M, R, F, "validator">>;
        params: Incoming["params"];
        role: R;
      }
    : S extends "onSuccess"
      ? HandlerOut<ResolveField<C, T, M, R, F, "handler">>
      : Error;
