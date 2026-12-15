import {
  Node,
  ObjectLiteralExpression,
  SyntaxKind,
  type CodeBlockWriter,
} from "ts-morph";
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

// export async function generate() {
//   const generated = generateTypes(functionConfig, returns);
//   const generatedTypeSaved = createSource(".bota/bota.config.generated.d.ts");

//   generatedTypeSaved.addImportDeclaration({
//     moduleSpecifier: "bota-cms",
//   });

//   const augmentation = generatedTypeSaved.addModule({
//     name: '"bota-cms"',
//     hasDeclareKeyword: true,
//   });

//   augmentation.addInterface({
//     name: "BotaRegistry",
//     properties: Object.entries(generated).map(([name, value]) =>
//       createProperties(name, value),
//     ),
//   });

//   await generatedTypeSaved.save();
// }

export async function generate() {
  const defineNode = source.getFirstDescendantByKind(SyntaxKind.CallExpression);
  const argsOfDefineBota = defineNode?.getArguments();
  if (!argsOfDefineBota) throw Error("Define Bota is Not Available");
  const tableConfig = argsOfDefineBota[0];
  const apiConfig = argsOfDefineBota[1];
  if (!Node.isObjectLiteralExpression(tableConfig) || !apiConfig)
    throw Error("Invalid configuration");

  const methods = extractPropertyValues(tableConfig, "methods");
  // console.log(methods);
  const tables = extractPropertyValues(tableConfig, "tables");
  // console.log(tables);
  const roles = extractPropertyValues(tableConfig, "roles");
  // console.log(roles);
  const functions = extractFunctionConfigs(tableConfig,"functions");
  const emptyTypeBody = populateEmptyTypeBody(tables, methods, roles, functions, Array.from(systemFunctions));
  // console.dir(emptyTypeBody, { depth: null });
  const returns = populateReturnTypes(
    apiConfig,
    emptyTypeBody,
    systemFunctions,
  );
  
  
  const generated = generateTypes(functionConfig, returns);
  // console.dir(generated, { depth: null });
  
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

function extractPropertyValues(node: Node | undefined, property: string) {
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

type ExtractedFunctionConfig = {
  name: string;
  methods?: string[];
  tables: string[];
  roles?: string[];
};

function extractFunctionConfigs(
  node: Node | undefined,
  property: string = "functions",
): ExtractedFunctionConfig[] {
  if (!Node.isObjectLiteralExpression(node))
    throw Error("Invalid configuration");

  const propertyNode = node.getProperty(property);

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

function display(node: Node | undefined) {
  if (!node) throw Error("Object Not Available");
  console.log(`${node.getKindName()} : ${node.getText()}`);
}

function populateReturnTypes(
  apiConfig: Node,
  returns: TypeTree,
  lifecycleFunctions: Set<string>,
): TypeTree {
  if (!Node.isObjectLiteralExpression(apiConfig)) {
    throw new Error("Invalid API configuration");
  }

  apiConfig.forEachDescendant((node, traversal) => {
    if (
      Node.isPropertyAssignment(node) ||
      Node.isMethodDeclaration(node)
    ) {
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

function populateEmptyTypeBody(
  tables: string[],
  methods: string[],
  roles: string[],
  customFunctions: ExtractedFunctionConfig[],
  lifecycleFunctions: string[],
): TypeTree {
  const createLifecycle = (): TypeTree =>
    Object.fromEntries(
      lifecycleFunctions.map(name => [name, {}])
    );

  const body = createLifecycle();

  for (const table of tables) {
    const tableBody = createLifecycle();

    for (const method of methods) {
      const methodBody = createLifecycle();

      const applicableFunctions = customFunctions.filter(
        fn =>
          fn.tables.includes(table) &&
          (!fn.methods || fn.methods.includes(method))
      );

      // Add custom functions at method level
      for (const fn of applicableFunctions) {
        methodBody[fn.name] = createLifecycle();
      }

      // Add roles and their applicable custom functions
      for (const role of roles) {
        const roleBody = createLifecycle();

        for (const fn of applicableFunctions) {
          if (!fn.roles || fn.roles.includes(role)) {
            roleBody[fn.name] = createLifecycle();
          }
        }

        methodBody[role] = roleBody;
      }

      tableBody[method] = methodBody;
    }

    body[table] = tableBody;
  }

  return body;
}