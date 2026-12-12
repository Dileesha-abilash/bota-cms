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
  const functionNames = new Set<string>(config.map((item) => item.name));
  function visit(current: TypeTree, inherited: ResolvedReturns = {}): TypeTree {
    const resolved: ResolvedReturns = {
      ...inherited,
    };

    const output: TypeTree = {};

    // Apply overrides at the current level
    for (const item of config) {
      const value = current[item.name];

      if (typeof value === "string" && value.trim().length > 0) {
        resolved[item.name] = value;
      }
    }

    // Generate lifecycle signatures
    for (const item of config) {
      output[item.name] = generateSignature(item, resolved);
    }

    // Recursively process child configurations
    for (const [key, value] of Object.entries(current)) {
      if (functionNames.has(key)) {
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
