import { Node, ObjectLiteralExpression } from "ts-morph";

export function getConfigPath(
  node: Node,
  root: ObjectLiteralExpression,
): string[] {
  const path: string[] = [];

  let current: Node | undefined = node;

  while (current && current !== root) {
    if (
      Node.isPropertyAssignment(current) ||
      Node.isMethodDeclaration(current)
    ) {
      path.push(current.getName());
    }

    current = current.getParent();
  }

  if (current !== root) {
    throw new Error("Node is outside Bota configuration");
  }

  return path.reverse();
}
