import {
  Node,
  SyntaxKind,
  VariableDeclarationKind,
} from "ts-morph";
import { functionConfig, systemFunctions } from "./default/system-functions";
import { initSource } from "./source/init-source";
import { createSource } from "./source/create-source";
import { generateTypes } from "./tree/visit";
import { createProperties } from "./tree/create-properties";
import { extractPropertyValues } from "./tree/extractPropertyValues";
import { populateReturnTypes } from "./tree/populateReturnTypes";
import { populateEmptyTypeBody } from "./default/populateEmptyTypeBody";
import { extractFunctionConfigs } from "./extract/extractFunctionConfigs";
import { extractValidationTree } from "./tree/extract-validation-tree";
import { writeValidationTree } from "./tree/write-validation-tree";

export async function generate() {
  const source = initSource("bota.config.ts");
  const defineNode = source.getDescendantsOfKind(SyntaxKind.CallExpression)
    .find(node => node.getExpression().getText() === "defineBota");
  const argsOfDefineBota = defineNode?.getArguments();
  if (!argsOfDefineBota) throw Error("Define Bota is Not Available");
  const tableConfig = argsOfDefineBota[0];
  const apiConfig = argsOfDefineBota[1];
  if (!Node.isObjectLiteralExpression(tableConfig) || !apiConfig)
    throw Error("Invalid configuration");
  const defaultRole = tableConfig
    .getPropertyOrThrow("defaultRole")
    .asKindOrThrow(SyntaxKind.PropertyAssignment)
    .getInitializerIfKindOrThrow(SyntaxKind.StringLiteral)
    .getLiteralValue();

  const methods = extractPropertyValues(tableConfig, "methods");
  // console.log(methods);
  const tables = extractPropertyValues(tableConfig, "tables");
  // console.log(tables);
  const roles = extractPropertyValues(tableConfig, "roles");
  // console.log(roles);
  const functions = extractFunctionConfigs(tableConfig, "functions");
  const emptyTypeBody = populateEmptyTypeBody(tables, methods, roles, functions, Array.from(systemFunctions));
  // console.dir(emptyTypeBody, { depth: null });
  const returns = populateReturnTypes(
    apiConfig,
    emptyTypeBody,
    systemFunctions,
  );


  const generated = generateTypes(functionConfig, returns);
  // console.dir(generated, { depth: null });

  // Validation tree generation
  const validation = extractValidationTree(
    tables,
    methods,
    roles,
    functions,
    apiConfig,
    defaultRole,
    returns.validationOverrides,
  );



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

  const validationSource = createSource(
    ".bota/bota.validation.generated.ts",
  );

  validationSource.addImportDeclaration({
    moduleSpecifier: "arktype",
    namedImports: ["type"],
  });

  if (returns.schemaImports.size) {
    validationSource.addImportDeclaration({moduleSpecifier:"drizzle-orm/arktype",
      namedImports:["createInsertSchema","createUpdateSchema"]});
    for (const [moduleSpecifier, namespaceImport] of returns.schemaImports)
      validationSource.addImportDeclaration({moduleSpecifier,namespaceImport});
  }

  validationSource.addVariableStatement({
    isExported: true,
    declarationKind: VariableDeclarationKind.Const,
    declarations: [
      {
        name: "validationTree",
        initializer: (writer) => {
          writeValidationTree(writer, validation);
        },
      },
    ],
  });
  await validationSource.save()

}


