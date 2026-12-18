import { resolve } from "node:path";
import {
  Node, ts, TypeFormatFlags, type ObjectLiteralExpression,
  type SourceFile, type Type,
} from "ts-morph";
import type { ReturnAnalysis } from "./populateReturnTypes";
import { typeToValidation } from "./type-to-validation";

import type { TypeTree } from "./type-tree";
import type { FunctionReturnsConfig } from "../default/system-functions";

const hooks = ["validation", "handler", "onSuccess", "onError"] as const;
type Hook = typeof hooks[number];
type Metadata = { contextual?: Type; input?: Type; output: Type; node: Node };
type Row = Partial<Record<Hook, Metadata>>;
const key = (path: string[]) => JSON.stringify(path);

function collect(api: ObjectLiteralExpression) {
  const rows = new Map<string, Row>();
  function visit(obj: ObjectLiteralExpression, path: string[]) {
    const row: Row = {};
    rows.set(key(path), row);
    for (const prop of obj.getProperties()) {
      if (!Node.isMethodDeclaration(prop) && !Node.isPropertyAssignment(prop)
          && !Node.isShorthandPropertyAssignment(prop))
        throw Error("Unsupported config member: " + prop.getText());
      const nameNode = prop.getNameNode();
      if (Node.isComputedPropertyName(nameNode)) throw Error("Use literal config keys");
      const name = Node.isStringLiteral(nameNode) ? nameNode.getLiteralValue() : prop.getName();
      const value = Node.isPropertyAssignment(prop) ? prop.getInitializerOrThrow()
        : Node.isShorthandPropertyAssignment(prop) ? prop.getNameNode() : prop;
      if (Node.isObjectLiteralExpression(value)) {
        visit(value, [...path, name]);
        continue;
      }
      if (!hooks.some(h => h === name)) continue;
      const signatures = value.getType().getCallSignatures();
      const sig = signatures[0];
      if (!sig || signatures.length !== 1 || sig.getTypeParameters().length
          || sig.getParameters().length > 1
          || sig.getParameters().some(p => p.getDeclarations().some(d =>
            Node.isParameterDeclaration(d) && d.isRestParameter())))
        throw Error("Expected one concrete signature for " + [...path, name].join("."));
      const parameter = sig.getParameters()[0];
      // Inline unannotated arguments may be contextual types from a previous run.
      const inline = Node.isMethodDeclaration(value) || Node.isArrowFunction(value)
        || Node.isFunctionExpression(value);
      const declared = !inline || !!value.getParameters()[0]?.getTypeNode();
      const input = declared ? parameter?.getTypeAtLocation(value) : undefined;
      row[name as Hook] = {
        contextual: parameter?.getTypeAtLocation(value),
        input: input?.isAny() ? undefined : input,
        output: sig.getReturnType(), node: value,
      };
    }
  }
  visit(api, []);
  return rows;
}

function candidates(path: string[], opts: ReturnAnalysis) {
  const base = path.slice();
  const custom = opts.customNames.includes(base.at(-1) ?? "") ? base.pop() : undefined;
  const levels: string[][] = [];
  while (base.length) {
    levels.push(base.slice());
    if (base.length === 3 && opts.roles.includes(base[2]!) && base[2] !== opts.defaultRole)
      levels.push([...base.slice(0, 2), opts.defaultRole]);
    base.pop();
  }
  levels.push([]);
  return custom ? [...levels.map(p => [...p, custom]), ...levels] : levels;
}

function render(tree: TypeTree): string {
  return "{\n" + Object.entries(tree).map(([name, value]) =>
    JSON.stringify(name) + "?: " +
    (typeof value === "string" ? value : render(value)) + ";"
  ).join("\n") + "\n}";
}

function declaration(tree: TypeTree): string {
  return 'import "bota-cms";\n' +
    'declare module "bota-cms" {\n' +
    'interface BotaRegistry ' + render(tree) + '\n}\n';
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
  const print = (t?: Type) => t?.getText(
    target,
    TypeFormatFlags.NoTruncation | TypeFormatFlags.UseFullyQualifiedType,
  ) ?? "unknown";

  function visit(branch: object, path: string[]): TypeTree {
    const chain = candidates(path, returns).map(p => rows.get(key(p)));
    const get = (hook: Hook) => chain.find(row => row?.[hook])?.[hook];
    const validation = get("validation");
    const handler = get("handler");
    const local = rows.get(key(path));

    const schema = validation?.output;
    const validated = schema?.getCallSignatures().length
      ? schema.getProperty("infer")?.getTypeAtLocation(validation!.node)
      : undefined;

    const contract = handler?.input ??
      (handler !== local?.handler ? handler?.contextual : undefined);

    const label = path.join(".") || "<global>";
    const validOutput = validated && !validated.isAny()
      ? validated : undefined;
    const required = contract && !contract.isAny() && !contract.isUnknown()
      ? contract : undefined;
    const mismatch = !!(validOutput && required && !validOutput.isAssignableTo(required));

    // The supplied validator is preferred when compatible. Otherwise the
    // resolved handler contract supplies the generated schema, if representable.
    // Never execute or mutate the user's actual validation function.
    if (!validOutput || mismatch) {
      const fallback = required && handler
        ? typeToValidation(required, handler.node)
        : undefined;
      if (validation || required) validationOverrides.set(key(path), fallback);

      if (validation || (required && !fallback)) {
        // Report once per source pair rather than repeating inherited issues
        // for every table/method/role combination.
        const issueKey = JSON.stringify([
          validation?.node.getStart(), handler?.node.getStart(),
          print(validOutput), print(required),
        ]);
        const reason = mismatch
          ? "validation produces " + print(validOutput) + " but handler requires " + print(required)
          : validation
            ? "validation has no statically known ArkType output"
            : "handler input has no supported generated schema";
        if (!issues.has(issueKey)) {
          issues.set(issueKey, label + ": " + reason + (fallback
            ? "; generated validation tree uses the handler type. Fix the supplied validator before using it at runtime."
            : "; no safe generated schema is available."));
        }
      }
    }

    const expected = print(required);
    const input = print(local?.handler?.input ?? (
      mismatch || !validOutput ? required : validOutput
    ));
    const signatures: Record<Hook, string> = {
      validation: '(args: import("bota-cms").BotaRequest) => ' +
        '{ (data: unknown): unknown; readonly infer: ' + expected + ' }',
      handler: '(args: ' + input + ') => unknown',
      onSuccess: '(args: Awaited<' + print(handler?.output) + '>) => void',
      onError: '(args: Error) => void',
    };

    const out: TypeTree = Object.create(null);
    for (const fn of config) {
      if (!hooks.some(h => h === fn.name)) {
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
  const filename = resolve(
    source.getDirectoryPath(),
    ".bota/bota.config.generated.d.ts",
  );

  const existing = project.getSourceFile(filename);
  // Also load a pre-existing on-disk file if it was excluded from tsconfig.
  const target = existing ?? project.addSourceFileAtPathIfExists(filename)
    ?? project.createSourceFile(filename, "");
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

        const errors = target.getPreEmitDiagnostics()
          .filter(d => d.getCategory() === ts.DiagnosticCategory.Error);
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
