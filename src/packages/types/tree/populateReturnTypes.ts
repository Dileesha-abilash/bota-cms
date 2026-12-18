import {
  Node,
  SyntaxKind,
  type ObjectLiteralExpression,
} from "ts-morph";

import type { TypeTree } from "./type-tree";

export interface ReturnAnalysis {
  api: ObjectLiteralExpression;
  shape: TypeTree;
  roles: string[];
  defaultRole: string;
  customNames: string[];
  systemFunctions: ReadonlySet<string>;
  schemaImports: Map<string,string>;
  validationOverrides: Map<string, string | undefined>;
}

/**
 * Preserve the source nodes so generateTypes can repeatedly ask
 * TypeScript for fresh semantic types after contextual typing changes.
 */
export function populateReturnTypes(
  apiConfig: Node,
  emptyTypeBody: TypeTree,
  systemFunctions: ReadonlySet<string>,
): ReturnAnalysis {
  if (!Node.isObjectLiteralExpression(apiConfig)) {
    throw Error("Expected a literal Bota API definition");
  }

  const call = apiConfig.getParentIfKind(SyntaxKind.CallExpression);
  const config = call?.getArguments()[0];

  if (!Node.isObjectLiteralExpression(config)) {
    throw Error("Expected defineBota(config, api)");
  }

  const tableConfig = config;
  const defaultRole = tableConfig.getPropertyOrThrow("defaultRole")
    .asKindOrThrow(SyntaxKind.PropertyAssignment)
    .getInitializerIfKindOrThrow(SyntaxKind.StringLiteral)
    .getLiteralValue();

  function array(name: string) {
    const p = tableConfig.getProperty(name);
    if (!p) return [];
    return p.asKindOrThrow(SyntaxKind.PropertyAssignment)
      .getInitializerIfKindOrThrow(SyntaxKind.ArrayLiteralExpression)
      .getElements();
  }

  const roles = array("roles").map(n =>
    n.asKindOrThrow(SyntaxKind.StringLiteral).getLiteralValue(),
  );

  if (!roles.includes(defaultRole)) {
    throw Error("defaultRole must appear in roles");
  }

  const customNames = array("functions").map(n => {
    if (Node.isStringLiteral(n)) return n.getLiteralValue();
    return n.asKindOrThrow(SyntaxKind.ObjectLiteralExpression)
      .getPropertyOrThrow("name")
      .asKindOrThrow(SyntaxKind.PropertyAssignment)
      .getInitializerIfKindOrThrow(SyntaxKind.StringLiteral)
      .getLiteralValue();
  });

  return {
    api: apiConfig,
    shape: emptyTypeBody,
    roles,
    defaultRole,
    customNames,
    systemFunctions,
    schemaImports: new Map(),
    validationOverrides: new Map(),
  };
}
