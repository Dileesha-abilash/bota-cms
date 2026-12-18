import { Node, type Type } from "ts-morph";

export function extractPropertyValues(node: Node | undefined, property: string): string[] {
  if (!Node.isObjectLiteralExpression(node)) throw Error("Invalid configuration");
  const member = node.getProperty(property);
  const expr = Node.isPropertyAssignment(member)
    ? member.getInitializerOrThrow()
    : Node.isShorthandPropertyAssignment(member)
      ? member.getNameNode()
      : undefined;
  if (!expr) throw Error("Missing " + property);
  function values(n: Node, seen = new Set<Node>()): string[] {
    if (seen.has(n)) throw Error("Circular config: " + property);
    seen.add(n);
    if (
      Node.isAsExpression(n) ||
      Node.isSatisfiesExpression(n) ||
      Node.isParenthesizedExpression(n)
    )
      return values(n.getExpression(), seen);
    if (Node.isArrayLiteralExpression(n)) {
      const items = n.getElements();
      if (items.every(Node.isStringLiteral)) return items.map((e) => e.getLiteralValue());
    }
    if (Node.isIdentifier(n)) {
      const decl = n.getDefinitionNodes().find(Node.isVariableDeclaration);
      if (decl?.getInitializer()) return values(decl.getInitializerOrThrow(), seen);
    }
    const element = n.getType().getNumberIndexType();
    if (element?.isNever()) return [];
    const types: Type[] = element?.isUnion() ? element.getUnionTypes() : element ? [element] : [];
    if (!types.length || !types.every((t) => t.isStringLiteral()))
      throw Error("Expected literal names or a typed selection for " + property);
    return types.map((t) => String(t.getLiteralValue()));
  }
  return values(expr);
}
