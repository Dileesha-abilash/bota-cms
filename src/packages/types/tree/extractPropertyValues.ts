import { Node } from "ts-morph";

export function extractPropertyValues(node: Node | undefined, property: string) {
  if (!node) throw Error("Object Not Available");
  if (!Node.isObjectLiteralExpression(node))
    throw Error("Invalid configuration");
  const propertyNode = node.getProperty(property);
  if (!Node.isPropertyAssignment(propertyNode)) {
    throw Error("Invalid configuration");
  }
  const initializer = propertyNode.getInitializer();
  if (Node.isArrayLiteralExpression(initializer)) {
    return initializer
      .getElements()
      .filter(Node.isStringLiteral)
      .map((n) => n.getLiteralValue());
  }

  return [];
}
