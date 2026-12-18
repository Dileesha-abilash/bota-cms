import { Node } from "ts-morph";
import type { ExtractedFunctionConfig } from "./ExtractedFunctionConfig";
import { extractPropertyValues } from "../tree/extractPropertyValues";

export function extractFunctionConfigs(
  node: Node | undefined,
  property: string = "functions"): ExtractedFunctionConfig[] {
  if (!Node.isObjectLiteralExpression(node))
    throw Error("Invalid configuration");

  const propertyNode = node.getProperty(property);

  if (!propertyNode) return [];
  if (!Node.isPropertyAssignment(propertyNode))
    throw Error("Invalid function configuration");

  const initializer = propertyNode.getInitializer();

  if (!Node.isArrayLiteralExpression(initializer))
    throw Error("Expected an array");

  return initializer.getElements().map((element) => {
    if (!Node.isObjectLiteralExpression(element))
      throw Error("Invalid function object");

    const name = element.getProperty("name");

    if (!Node.isPropertyAssignment(name))
      throw Error("Function name is missing");

    const nameValue = name.getInitializer();

    if (!Node.isStringLiteral(nameValue))
      throw Error("Invalid function name");

    return {
      name: nameValue.getLiteralValue(),
      tables: extractPropertyValues(element, "tables"),
      methods: element.getProperty("methods")
        ? extractPropertyValues(element, "methods")
        : undefined,
      roles: element.getProperty("roles")
        ? extractPropertyValues(element, "roles")
        : undefined,
    };
  });
}
