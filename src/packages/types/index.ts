import {
  Node,
  Project,
  type CodeBlockWriter,
  type ObjectLiteralExpression,
} from "ts-morph";
import path from "node:path";
import { cwd } from "node:process";

// ==========================================
// 1. Type definitions
// ==========================================

type SystemFunctions = "validation" | "handler" | "onSuccess" | "onError";

type FunctionReturnsConfig = {
  name: SystemFunctions;
  returns: string;
  dynamicArgs?: SystemFunctions[];
  staticArgs?: string;
  defaultArgs?: string;
};

type TypeTree = {
  [key: string]: string | TypeTree;
};

type ResolvedReturns = Partial<Record<SystemFunctions, string>>;

// ==========================================
// 2. Lifecycle configuration
// ==========================================

const functionConfig: FunctionReturnsConfig[] = [
  {
    name: "validation",
    returns: "unknown",
    staticArgs: "Request",
  },
  {
    name: "handler",
    returns: "unknown",
    dynamicArgs: ["validation"],
    defaultArgs: "unknown",
  },
  {
    name: "onSuccess",
    returns: "void",
    dynamicArgs: ["handler"],
    defaultArgs: "unknown",
  },
  {
    name: "onError",
    returns: "void",
    staticArgs: "Error",
  },
];
const systemFunctions = new Set<string>(
  functionConfig.map((item) => item.name),
);

// ==========================================
// 3. Initialize project
// ==========================================

const project = new Project({
  compilerOptions: {
    strict: true,
  },
});

const sourceFile = project.addSourceFileAtPath(
  path.join(cwd(), "bota.config.ts"),
);

// ==========================================
// 4. Initialize return-type tree
// ==========================================

const tables = ["posts", "users"] as const;
const operations = ["create", "update"] as const;

function createEmptySystemFunc(): TypeTree {
  return Object.fromEntries(functionConfig.map((item) => [item.name, {}]));
}

const returns: TypeTree = {
  ...createEmptySystemFunc(),

  ...Object.fromEntries(
    tables.map((table) => [
      table,
      {
        ...createEmptySystemFunc(),

        ...Object.fromEntries(
          operations.map((operation) => [operation, createEmptySystemFunc()]),
        ),
      },
    ]),
  ),
};

// ==========================================
// 5. Set nested object value
// ==========================================

function setPath(obj: TypeTree, keys: string[], value: string) {
  const last = keys.at(-1);

  if (last === undefined) return;

  let current = obj;

  for (const key of keys.slice(0, -1)) {
    let next = current[key];

    if (next === undefined) {
      next = {};
      current[key] = next;
    }

    if (typeof next !== "object") {
      throw new Error(`Invalid configuration path: ${keys.join(".")}`);
    }

    current = next;
  }

  current[last] = value;
}

// ==========================================
// 6. Find Bota configuration object
// ==========================================

const rootConfig = sourceFile.forEachDescendant((node) => {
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

// ==========================================
// 7. Extract configuration path
// ==========================================

function getConfigPath(node: Node, root: ObjectLiteralExpression): string[] {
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

// ==========================================
// 8. Extract lifecycle return types
// ==========================================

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

// ==========================================
// 9. Generate individual function signature
// ==========================================

function generateSignature(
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

// ==========================================
// 10. Generate signature tree with inheritance
// ==========================================

function generateTypes(
  config: FunctionReturnsConfig[],
  returns: TypeTree,
): TypeTree {
  const functionNames = new Set<string>(config.map((item) => item.name));

  function visit(current: TypeTree, inherited: ResolvedReturns = {}): TypeTree {
    const resolved: ResolvedReturns = {
      ...inherited,
    };

    const output: TypeTree = {};

    // Apply overrides at the current level
    for (const item of config) {
      const value = current[item.name];

      if (typeof value === "string" && value.trim().length > 0) {
        resolved[item.name] = value;
      }
    }

    // Generate lifecycle signatures
    for (const item of config) {
      output[item.name] = generateSignature(item, resolved);
    }

    // Recursively process child configurations
    for (const [key, value] of Object.entries(current)) {
      if (functionNames.has(key)) {
        continue;
      }

      if (typeof value === "object" && value !== null) {
        output[key] = visit(value, resolved);
      }
    }

    return output;
  }

  return visit(returns);
}

// ==========================================
// 11. Generate nested object type expressions
// ==========================================

function writeTypeTree(writer: CodeBlockWriter, tree: TypeTree) {
  writer.block(() => {
    for (const [key, value] of Object.entries(tree)) {
      const optional = systemFunctions.has(key) ? "?" : "";

      writer.write(`${JSON.stringify(key)}${optional}: `);

      if (typeof value === "string") {
        writer.write(value);
      } else {
        writeTypeTree(writer, value);
      }

      writer.writeLine(";");
    }
  });
}

export async function generate() {
  const generated = generateTypes(functionConfig, returns);
  const generatedFilePath = path.join(
    process.cwd(),
    ".bota/bota.config.generated.d.ts",
  );

  const saved = project.createSourceFile(generatedFilePath, "", {
    overwrite: true,
  });

  saved.addImportDeclaration({
    moduleSpecifier: "bota-cms",
  });

  const augmentation = saved.addModule({
    name: '"bota-cms"',
    hasDeclareKeyword: true,
  });

  augmentation.addInterface({
    name: "BotaRegistry",

    properties: Object.entries(generated).map(([name, value]) => ({
      name: JSON.stringify(name),

      hasQuestionToken: true,

      type:
        typeof value === "string"
          ? value
          : (writer: CodeBlockWriter) => {
              writeTypeTree(writer, value);
            },
    })),
  });

  await saved.save();
}
