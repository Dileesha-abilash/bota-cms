import { type Node, type Type } from "ts-morph";

type Definition = string | Definition[] | { [key: string]: Definition };

/**
 * Convert a supported, concrete TypeScript input type to an ArkType
 * definition without evaluating user code. Return undefined for types
 * whose runtime semantics cannot be recovered safely.
 */
export function typeToValidation(input: Type, location: Node): string | undefined {
  function visit(t: Type, ancestors: Set<object>): Definition | undefined {
    if (t.isAny() || t.isUnknown() || t.isNever()) return undefined;
    if (t.isString()) return "string";
    if (t.isNumber()) return "number";
    if (t.isBoolean()) return "boolean";
    if (t.isNull()) return "null";
    if (t.isUndefined()) return "undefined";
    if (t.isBigInt()) return "bigint";
    if (t.isBooleanLiteral()) return t.getText(location);
    if (t.isStringLiteral()) return JSON.stringify(t.getLiteralValue());
    if (t.isNumberLiteral()) return String(t.getLiteralValue());

    if (ancestors.has(t.compilerType)) return undefined;
    const next = new Set(ancestors).add(t.compilerType);

    if (t.isUnion()) {
      const branches = t.getUnionTypes().map(part => visit(part, next));
      if (branches.some(part => part === undefined)) return undefined;
      return branches.reduce<Definition | undefined>(
        (acc, part) => acc === undefined ? part : [acc, "|", part!], undefined,
      );
    }

    if (t.isArray() || t.isReadonlyArray()) {
      const element = t.getArrayElementType();
      const def = element && visit(element, next);
      return def === undefined ? undefined : [def, "[]"];
    }

    // Do not approximate nominal classes, tuples, callable types, index
    // signatures, mapped intersections, or other unsupported contracts.
    if (!t.isObject() || t.isClass() || t.isTuple() || t.isIntersection()
      || t.getCallSignatures().length || t.getConstructSignatures().length
      || t.getStringIndexType() || t.getNumberIndexType()) return undefined;

    const properties = t.getProperties();
    if (!properties.length) return undefined;

    const object: Record<string, Definition> = Object.create(null);
    for (const prop of properties) {
      const name = prop.getName();
      // ArkType reserves some keys/operators; do not reinterpret them.
      if (name.startsWith("__@") || ["+", "__proto__", "constructor"].includes(name)
        || /[?\[\]\\]/.test(name)) return undefined;
      const value = visit(prop.getTypeAtLocation(location), next);
      if (value === undefined) return undefined;
      object[name + (prop.isOptional() ? "?" : "")] = value;
    }

    return object;
  }

  const definition = visit(input, new Set());
  return definition === undefined ? undefined : `type(${JSON.stringify(definition)})`;
}
