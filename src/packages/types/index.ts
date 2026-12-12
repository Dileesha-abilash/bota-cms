import { Node, type CodeBlockWriter } from "ts-morph";
import { functionConfig, systemFunctions } from "./default/system-functions";
import { initSource } from "./source/init-source";
import { createSource } from "./source/create-source";
import { setPath } from "./tree/set-path";
import type { TypeTree } from "./tree/type-tree";
import { getConfigPath } from "./tree/get-path";
import { createReturnsBase } from "./default/create-return-base";
import { generateTypes } from "./tree/visit";
import { writeTypeTree } from "./tree/write-tree";
import { createProperties } from "./tree/create-properties";

const source = initSource("bota.config.ts");


const tables = ["posts", "users"];
const operations = ["create", "update"];

const returns: TypeTree = createReturnsBase(tables, operations);

const rootConfig = source.forEachDescendant((node) => {
  if (!Node.isCallExpression(node)) return;

  const expression = node.getExpression();

  if (Node.isIdentifier(expression) && expression.getText() === "defineBota") {
    const argument = node.getArguments()[0];

    if (Node.isObjectLiteralExpression(argument)) {
      return argument;
    }
  }
});

if (!rootConfig) {
  throw new Error("Bota configuration not found");
}

rootConfig.forEachDescendant((node, traversal) => {
  if (Node.isPropertyAssignment(node) || Node.isMethodDeclaration(node)) {
    const name = node.getName();

    if (!systemFunctions.has(name)) return;

    const fn = Node.isPropertyAssignment(node) ? node.getInitializer() : node;

    if (Node.isFunctionLikeDeclaration(fn)) {
      const path = getConfigPath(node, rootConfig);

      const returnType = fn.getReturnType().getText(fn);

      setPath(returns, path, returnType);

      traversal.skip();

      return;
    }
  }

  // Do not explore unrelated function bodies
  if (Node.isFunctionLikeDeclaration(node)) {
    traversal.skip();
  }
});

export async function generate() {
  const generated = generateTypes(functionConfig, returns);
  const generatedTypeSaved = createSource(".bota/bota.config.generated.d.ts");

  generatedTypeSaved.addImportDeclaration({
    moduleSpecifier: "bota-cms",
  });

  const augmentation = generatedTypeSaved.addModule({
    name: '"bota-cms"',
    hasDeclareKeyword: true,
  });

  augmentation.addInterface({
    name: "BotaRegistry",

    properties: Object.entries(generated).map(([name, value]) =>
      createProperties(name, value),
    ),
  });

  await generatedTypeSaved.save();
}
