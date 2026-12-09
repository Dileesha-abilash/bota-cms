import type {
  AnyConfig, Field, FnNameOf, Incoming, Methods, Node,
  ResolvedNode, ResolveField, RoleOf, TableOf,
  ValidatorInput, ValidatorOutput,
} from "./types";

// ---------- runtime ----------
export function createResolver<const C extends AnyConfig>(config: C) {
  return function resolve<
    T extends TableOf<C>,
    M extends Methods,
    R extends RoleOf<C>,
    F extends FnNameOf<C>,
  >(t: T, m: M, r: R, f: F): ResolvedNode<C, T, M, R, F> {
    const g = config as Record<string, any>;

    // most specific -> least specific (same order as the type-level Or chain)
    const nodes: (Node | undefined)[] = [
      g[t]?.[m]?.[r]?.[f], // role
      g[t]?.[m]?.[f],      // method
      g[t]?.[f],           // table
      g[f],                // global
    ];

    // each field falls back independently
    const pick = <K extends Field>(k: K) =>
      nodes.find((n) => n?.[k] !== undefined)?.[k];

    return {
      validator: pick("validator"),
      handler: pick("handler"),
      onSuccess: pick("onSuccess"),
      onError: pick("onError"),
    } as ResolvedNode<C, T, M, R, F>;
  };
}

