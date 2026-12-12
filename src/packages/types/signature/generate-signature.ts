import type { ResolvedReturns } from "../default/resolved-returns";
import type { FunctionReturnsConfig } from "../default/system-functions";

export function generateSignature(
  config: FunctionReturnsConfig,
  resolved: ResolvedReturns,
): string {
  const args: string[] = [];

  // Add static arguments
  if (config.staticArgs) {
    args.push(config.staticArgs);
  }

  // Add dynamically resolved arguments
  for (const dependency of config.dynamicArgs ?? []) {
    const type = resolved[dependency];

    if (type) {
      args.push(type);
    }
  }

  // Combine arguments or apply fallback
  const argsType =
    args.length === 0
      ? (config.defaultArgs ?? "unknown")
      : args.length === 1
        ? args[0]
        : args.map((type) => `(${type})`).join(" & ");

  return `(args: ${argsType}) => ${config.returns}`;
}
