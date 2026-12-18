import type { ResolvedReturns } from "../default/resolved-returns";
import type {
  FunctionReturnsConfig,
  SystemFunctions,
} from "../default/system-functions";
import { generateSignature } from "../signature/generate-signature";
import type { TypeTree } from "./type-tree";

///
/// TODO
export function generateTypes(
  config: FunctionReturnsConfig[],
  returns: TypeTree,
): TypeTree {
  const lifecycleFunctionNames = new Set<string>(config.map((item) => item.name));
  function visit(current: TypeTree, inherited: ResolvedReturns = {}): TypeTree {
    const resolved: ResolvedReturns = {
      ...inherited,
    };

    const output: TypeTree = {};

    // Apply overrides at the current level
    for (const lifeCycleFunction of config) {
      const value = current[lifeCycleFunction.name];

      if (typeof value === "string" && value.trim().length > 0) {
        resolved[lifeCycleFunction.name] = value;
      }
    }

    // Generate lifecycle signatures
    for (const lifeCycleFunction of config) {
      output[lifeCycleFunction.name] = generateSignature(lifeCycleFunction, resolved);
    }

    // Recursively process child configurations
    for (const [key, value] of Object.entries(current)) {
      if (lifecycleFunctionNames.has(key)) {
        continue;
      }

      if (typeof value === "object" && value !== null) {
        output[key] = visit(value, resolved);
      }
    }

    return output;
  }

  return visit(returns);
}
