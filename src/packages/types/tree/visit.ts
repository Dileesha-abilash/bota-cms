import { fallbackPaths } from "../../core/fallback";
import { resolve } from "node:path";
import {
  Node,
  ts,
  TypeFormatFlags,
  type ObjectLiteralExpression,
  type SourceFile,
  type Type,
} from "ts-morph";
import type { ReturnAnalysis } from "./populateReturnTypes";
import { typeToValidation } from "./type-to-validation";

import type { TypeTree } from "./type-tree";
import type { FunctionReturnsConfig } from "../default/system-functions";

const hooks = ["validation", "handler", "onSuccess", "onError"] as const;
type Hook = (typeof hooks)[number];
type Metadata = { kind?: string; contextual?: Type; input?: Type; output: Type; node: Node };
type Row = Partial<Record<Hook, Metadata>>;
const key = (path: string[]) => JSON.stringify(path);

function collect(api: ObjectLiteralExpression) {
  const rows = new Map<string, Row>();
  function visit(obj: ObjectLiteralExpression, path: string[]) {
    const row: Row = {};
    rows.set(key(path), row);
    for (const prop of obj.getProperties()) {
      if (
        !Node.isMethodDeclaration(prop) &&
        !Node.isPropertyAssignment(prop) &&
        !Node.isShorthandPropertyAssignment(prop)
      )
        throw Error("Unsupported config member: " + prop.getText());
      const nameNode = prop.getNameNode();
      if (Node.isComputedPropertyName(nameNode)) throw Error("Use literal config keys");
      const name = Node.isStringLiteral(nameNode) ? nameNode.getLiteralValue() : prop.getName();
      const value = Node.isPropertyAssignment(prop)
        ? prop.getInitializerOrThrow()
        : Node.isShorthandPropertyAssignment(prop)
          ? prop.getNameNode()
          : prop;
      if (Node.isObjectLiteralExpression(value)) {
        visit(value, [...path, name]);
        continue;
      }
      if (!hooks.some((h) => h === name)) continue;
      const factory = value.getType();
      const kind = factory.getProperty("__botaKind")?.getTypeAtLocation(value).getLiteralValue();
      if (typeof kind === "string") {
        if ((kind === "validation" ? "validation" : "handler") !== name)
          throw Error("Wrong default at " + [...path, name].join("."));
        row[name] = { kind, output: factory, node: value };
        continue;
      }
      // An ArkType schema is itself callable. Its call returns data or ArkErrors,
      // whereas a lifecycle callback returns the schema.
      const signatures = factory.getCallSignatures();
      if (
        name === "validation" &&
        signatures.length &&
        factory.getProperty("infer") &&
        factory.getProperty("~standard")
      ) {
        row.validation = { output: factory, node: value };
        continue;
      }
      const sig = signatures[0];
      if (
        !sig ||
        signatures.length !== 1 ||
        sig.getTypeParameters().length ||
        sig.getParameters().length > 1 ||
        sig
          .getParameters()
          .some((p) =>
            p.getDeclarations().some((d) => Node.isParameterDeclaration(d) && d.isRestParameter()),
          )
      )
        throw Error("Expected one concrete signature for " + [...path, name].join("."));
      const parameter = sig.getParameters()[0];
      // Inline unannotated arguments may be contextual types from a previous run.
      const inline =
        Node.isMethodDeclaration(value) ||
        Node.isArrowFunction(value) ||
        Node.isFunctionExpression(value);
      const declared = !inline || !!value.getParameters()[0]?.getTypeNode();
      const input = declared ? parameter?.getTypeAtLocation(value) : undefined;
      row[name as Hook] = {
        contextual: parameter?.getTypeAtLocation(value),
        input: input?.isAny() ? undefined : input,
        output: sig.getReturnType(),
        node: value,
      };
    }
  }
  visit(api, []);
  return rows;
}

function candidates(path: string[], opts: ReturnAnalysis) {
  const base = path.slice();
  const custom = opts.customNames.includes(base.at(-1) ?? "") ? base.pop() : undefined;
  const scoped = base.length >= 2;
  return fallbackPaths(base, opts.defaultRole, custom, scoped);
}

function field(t: Type | undefined, name: string, node: Node) {
  return t?.getProperty(name)?.getTypeAtLocation(node);
}

// Read each endpoint from the factory type; no config code runs during generation.
function specialize(
  meta: Metadata | undefined,
  path: string[],
  opts: ReturnAnalysis,
): Metadata | undefined {
  if (!meta?.kind) return meta;
  const [table, method] = path;
  if (!table || !method || opts.customNames.includes(method)) return undefined;
  const { kind, node, output } = meta;
  if (kind !== "validation" && kind !== "handler" && kind !== method)
    throw Error("Incompatible default " + kind + " at " + path.join("."));
  const routes = field(output, "__botaRoutes", node)?.getNonNullableType();
  const endpoint = field(field(routes, table, node), method, node);
  const isValidation = kind === "validation";
  const bound = field(endpoint, isValidation ? "validation" : "handler", node);
  if (!bound) throw Error("No enabled default for " + table + "." + method);
  if (isValidation) return { ...meta, output: bound };
  const sig = bound.getCallSignatures()[0]!;
  const result = sig.getReturnType();
  // The database builder also accepts SQL expressions and placeholders.
  // Use the corresponding Drizzle validator for the plain request fields.
  const input =
    method === "create" || method === "update"
      ? field(field(endpoint, "validation", node), "infer", node)
      : undefined;
  return { ...meta, input, output: result.getAwaitedType() ?? result };
}

function validationExpression(
  meta: Metadata,
  table: string,
  method: string,
  opts: ReturnAnalysis,
  target: SourceFile,
  inferred?: Type,
) {
  if (method === "read" || method === "delete") return 'type({ "+": "reject" })';
  const schema = field(meta.node.getType(), "__botaSchema", meta.node)?.getNonNullableType();
  const symbol = schema?.getProperty(table);
  const source = symbol?.getDeclarations()[0]?.getSourceFile();
  if (
    source &&
    source !== opts.api.getSourceFile() &&
    source.getExportedDeclarations().has(table)
  ) {
    const path = target.getRelativePathAsModuleSpecifierTo(source);
    if (!opts.schemaImports.has(path))
      opts.schemaImports.set(path, "schema" + opts.schemaImports.size);
    const factory = method === "create" ? "createInsertSchema" : "createUpdateSchema";
    return factory + "(" + opts.schemaImports.get(path) + "[" + JSON.stringify(table) + "])";
  }
  const fallback = inferred && typeToValidation(inferred, meta.node);
  if (!fallback)
    throw Error("Export " + table + " from a separate schema module to generate validation");
  return fallback;
}

function render(tree: TypeTree): string {
  return (
    "{\n" +
    Object.entries(tree)
      .map(
        ([name, value]) =>
          JSON.stringify(name) + "?: " + (typeof value === "string" ? value : render(value)) + ";",
      )
      .join("\n") +
    "\n}"
  );
}

function declaration(tree: TypeTree): string {
  return (
    'import "bota-cms";\n' +
    'declare module "bota-cms" {\n' +
    "interface BotaRegistry " +
    render(tree) +
    "\n}\n"
  );
}

/** Analyse one pass. The Type objects must never be reused across passes. */
function build(
  config: readonly FunctionReturnsConfig[],
  returns: ReturnAnalysis,
  target: SourceFile,
) {
  const rows = collect(returns.api);
  const issues = new Map<string, string>();
  const validationOverrides = new Map<string, string | undefined>();
  const print = (t?: Type) =>
    t?.getText(target, TypeFormatFlags.NoTruncation | TypeFormatFlags.UseFullyQualifiedType) ??
    "unknown";

  function visit(branch: object, path: string[]): TypeTree {
    const chain = candidates(path, returns).map((p) => rows.get(key(p)));
    const get = (hook: Hook) => chain.find((row) => row?.[hook])?.[hook];
    const validation = specialize(get("validation"), path, returns);
    const handler = specialize(get("handler"), path, returns);
    const local = rows.get(key(path));

    const schema = validation?.output;
    const validated = schema?.getCallSignatures().length
      ? schema.getProperty("infer")?.getTypeAtLocation(validation!.node)
      : undefined;

    const contract =
      handler?.input ?? (handler !== local?.handler ? handler?.contextual : undefined);

    const label = path.join(".") || "<global>";
    const validOutput = validated && !validated.isAny() ? validated : undefined;
    const required = contract && !contract.isAny() && !contract.isUnknown() ? contract : undefined;
    const mismatch = !!(validOutput && required && !validOutput.isAssignableTo(required));

    // The supplied validator is preferred when compatible. Otherwise the
    // resolved handler contract supplies the generated schema, if representable.
    // Never execute or mutate the user's actual validation function.
    if (validation?.kind && mismatch) {
      throw Error(
        label +
          ": default validation produces " +
          print(validOutput) +
          " but this handler requires " +
          print(required) +
          ". Supply an endpoint validator.",
      );
    }
    if (validation?.kind && path.length >= 3) {
      validationOverrides.set(
        key(path),
        validationExpression(validation, path[0]!, path[1]!, returns, target, validOutput),
      );
    } else if (!validOutput || mismatch) {
      const fallback = required && handler ? typeToValidation(required, handler.node) : undefined;
      if (validation || required) validationOverrides.set(key(path), fallback);

      if (validation || (required && !fallback)) {
        // Report once per source pair rather than repeating inherited issues
        // for every table/method/role combination.
        const issueKey = JSON.stringify([
          validation?.node.getStart(),
          handler?.node.getStart(),
          print(validOutput),
          print(required),
        ]);
        const reason = mismatch
          ? "validation produces " + print(validOutput) + " but handler requires " + print(required)
          : validation
            ? "validation has no statically known ArkType output"
            : "handler input has no supported generated schema";
        if (!issues.has(issueKey)) {
          issues.set(
            issueKey,
            label +
              ": " +
              reason +
              (fallback
                ? "; generated validation tree uses the handler type. Fix the supplied validator before using it at runtime."
                : "; no safe generated schema is available."),
          );
        }
      }
    }

    const expected = print(required);
    const input = print(
      local?.handler?.input ?? (mismatch || !validOutput ? required : validOutput),
    );
    const schemaType = "{ (data: unknown): unknown; readonly infer: " + expected + " }";
    // Keep just one contextual call signature so validation(request) is typed.
    const direct =
      'Function & { readonly "~standard": { readonly vendor: string }; readonly infer: ' +
      expected +
      " }";
    const signatures: Record<Hook, string> = {
      validation:
        "(" + direct + ') | ((args: import("bota-cms").BotaRequest) => ' + schemaType + ")",
      handler: "(args: " + input + ") => unknown",
      onSuccess: "(args: Awaited<" + print(handler?.output) + ">) => void",
      onError: "(args: Error) => void",
    };

    for (const hook of ["handler", "validation"] as const) {
      const kind = local?.[hook]?.kind;
      if (kind) {
        const marker = "{ readonly __botaKind: " + JSON.stringify(kind) + " }";
        // Allow a configured CRUD factory to be blocked before regeneration.
        signatures[hook] = hook === "handler" ? marker + ' | import("bota-cms").ErrorHandler' : marker;
      }
    }
    const out: TypeTree = Object.create(null);
    for (const fn of config) {
      if (!hooks.some((h) => h === fn.name)) {
        throw Error("Unsupported lifecycle: " + fn.name);
      }
      out[fn.name] = signatures[fn.name as Hook];
    }

    for (const [name, child] of Object.entries(branch)) {
      if (child && typeof child === "object" && !returns.systemFunctions.has(name)) {
        out[name] = visit(child, [...path, name]);
      }
    }
    return out;
  }

  return { tree: visit(returns.shape, []), issues: [...issues.values()], validationOverrides };
}

/**
 * Same invocation: generateTypes(functionConfig, returns)
 *
 * Use an in-memory overlay at the real declaration path. Restore it
 * afterwards so the existing index.ts remains responsible for writing.
 */
export function generateTypes(
  config: readonly FunctionReturnsConfig[],
  returns: ReturnAnalysis,
): TypeTree {
  const source = returns.api.getSourceFile();
  const project = source.getProject();
  const filename = resolve(source.getDirectoryPath(), ".bota/bota.config.generated.d.ts");

  const existing = project.getSourceFile(filename);
  // Also load a pre-existing on-disk file if it was excluded from tsconfig.
  const target =
    existing ??
    project.addSourceFileAtPathIfExists(filename) ??
    project.createSourceFile(filename, "");
  const original = target.getFullText();
  const wasInProject = !!existing;

  try {
    // Reset stale generated types before starting.
    target.replaceWithText(declaration({}));
    for (let pass = 0; pass < 6; pass++) {
      const { tree, issues, validationOverrides } = build(config, returns, target);
      const code = declaration(tree);

      if (code === target.getFullText()) {
        // A mismatch is an editor diagnostic, not a generation failure.
        // The generated validation signature exposes the required type.
        for (const issue of issues) console.warn("[Bota] " + issue);

        const errors = target
          .getPreEmitDiagnostics()
          .filter((d) => d.getCategory() === ts.DiagnosticCategory.Error);
        if (errors.length) {
          throw Error(project.formatDiagnosticsWithColorAndContext(errors));
        }

        returns.validationOverrides = validationOverrides;
        return tree;
      }
      target.replaceWithText(code);
    }

    throw Error("Bota types did not stabilize. Annotate dependent or recursive functions.");
  } finally {
    // Never save or delete the generated file here. index.ts owns it.
    if (wasInProject) target.replaceWithText(original);
    else target.forget();
  }
}
