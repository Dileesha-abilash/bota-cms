import { Node } from "ts-morph";
import { getConfigPath } from "./tree/get-path";
import { setPath } from "./tree/set-path";
import type { TypeTree } from "./tree/type-tree";

export function populateReturnTypes(
  apiConfig: Node,
  returns: TypeTree,
  lifecycleFunctions: Set<string>): TypeTree {
  if (!Node.isObjectLiteralExpression(apiConfig)) {
    throw new Error("Invalid API configuration");
  }

  apiConfig.forEachDescendant((node, traversal) => {
    if (Node.isPropertyAssignment(node) ||
      Node.isMethodDeclaration(node)) {
      const name = node.getName();

      if (lifecycleFunctions.has(name)) {
        const fn = Node.isPropertyAssignment(node)
          ? node.getInitializer()
          : node;

        if (Node.isFunctionLikeDeclaration(fn)) {
          const path = getConfigPath(node, apiConfig);
          const returnType = fn.getReturnType().getText(fn);

          setPath(returns, path, returnType);

          traversal.skip();
          return;
        }
      }
    }

    // Do not traverse function bodies
    if (Node.isFunctionLikeDeclaration(node)) {
      traversal.skip();
    }
  });

  return returns;
}
