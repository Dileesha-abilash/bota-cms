import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { type } from "arktype";
import { Project } from "ts-morph";
import { generate } from "../src/packages/types";

const root = process.cwd();
const fixture = mkdtempSync(join(root, ".bota-inference-test-"));
try {
  writeFileSync(join(fixture, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      strict: true, target: "ESNext", module: "ESNext",
      moduleResolution: "bundler", skipLibCheck: true, noEmit: true,
      paths: { "bota-cms": [join(root, "src/packages/core/index.ts")] },
    },
    include: ["*.ts", ".bota/**/*.ts"],
  }));
  writeFileSync(join(fixture, "service.ts"),
    'export function fun(name: string) { return name.length; }');
  process.chdir(fixture);

  const generatedPath = join(fixture, ".bota/bota.config.generated.d.ts");
  const validationPath = join(fixture, ".bota/bota.validation.generated.ts");
  const generatedValidation = () => readFileSync(validationPath, "utf8");
  let version = 0;
  const loadSchema = async () => {
    // Bun can reuse the old module for query-only URL changes.
    const snapshot = join(fixture, ".bota", "validation-" + (++version) + ".ts");
    writeFileSync(snapshot, generatedValidation());
    const module = await import(pathToFileURL(snapshot).href);
    return module.validationTree.post.create.guest;
  };
  function setup(body: string, withFunctions = true) {
    writeFileSync(join(fixture, "bota.config.ts"), `
      import { type } from "arktype";
      import { defineBota } from "bota-cms";
      import { fun } from "./service";
      const unrelated = Math.max(1, 2);
      defineBota({
        tables: ["post"], methods: ["create"],
        roles: ["guest", "admin"], defaultRole: "guest",
        ${withFunctions ? 'functions: [{ name: "publish", tables: ["post"] }],' : ""}
      }, { ${body} });
    `);
  }

  function check() {
    const project = new Project({ tsConfigFilePath: join(fixture, "tsconfig.json") });
    const errors = project.getPreEmitDiagnostics();
    if (errors.length) throw Error(project.formatDiagnosticsWithColorAndContext(errors));
  }

  setup(`validation(args) { return type({name:"string"}); },
    handler(args) { return args.name.toUpperCase(); },
    onSuccess(name) { name.toUpperCase(); },
    publish: { validation() { return type("boolean"); }, handler(flag) { return flag.valueOf(); } },
    post: { create: {
      guest: { validation() { return type("string"); }, handler: fun },
      admin: { handler: fun, onSuccess(n) { n.toFixed(); } }
    }}`);
  await generate();
  check();
  const initial = readFileSync(generatedPath, "utf8");
  assert.match(initial, /name: string/);
  assert.match(initial, /Awaited<string>/);
  assert.match(initial, /args: boolean/);
  setup('validation() { return type({name:"string"}); }, handler: fun');
  await generate();
  assert.notEqual(readFileSync(generatedPath, "utf8"), initial);
  assert.match(generatedValidation(), /type\("string"\)/);
  assert.match(readFileSync(generatedPath, "utf8"), /readonly infer: string/);
  // The conflicting user-written validator remains a type error, but
  // both generated files are now available to guide the editor.
  const invalid = new Project({ tsConfigFilePath: join(fixture, "tsconfig.json") });
  assert.ok(invalid.getPreEmitDiagnostics().length > 0);

  setup('validation() { return type("string"); }, handler: fun, onSuccess(n) { n.toFixed(); }');
  await generate();
  check();
  setup('validation() { return type({name:"string", age:"number"}); }, handler(args: {name: string}) { return args.name; }');
  await generate();
  check();
  assert.match(generatedValidation(), /age:\"number\"/);
  setup('validation() { return type({name:"number"}); }, handler(args: {name: string}) {}');
  await generate();
  assert.match(generatedValidation(), /type\(\{"name":"string"\}\)/);
  setup('validation() {return type({name:"string"})}, handler(args: {age: number}) {return args.age}');
  await generate();
  assert.match(generatedValidation(), /type\(\{"age":"number"\}\)/);
  const schema = await loadSchema();
  assert.deepEqual(schema({age: 42}), {age: 42});
  assert.ok(schema({name:"Alice"}) instanceof type.errors);
  setup('handler(args: {age: number; name?: string; tags: string[]; flag: "yes" | "no"}) {return args.age}');
  await generate();
  assert.match(generatedValidation(), /"age":"number"/);
  assert.match(generatedValidation(), /"name\?"/);
  assert.match(generatedValidation(), /"tags"/);
  const complex = await loadSchema();
  assert.ok(!(complex({age: 42, tags:["a"], flag:"yes"}) instanceof type.errors));
  assert.ok(complex({age: 42, tags:[7], flag:"yes"}) instanceof type.errors);
  check();
  setup('validation() { return type("string").pipe(s => s.length); }, async handler(n) { return n.toFixed(); }, onSuccess(s) { s.toUpperCase(); }');
  await generate();
  check();
  setup('validation() { return type("string"); }, handler: fun', false);
  await generate();
  check();
  console.log("Lifecycle inference integration tests passed");
} finally {
  process.chdir(root);
  rmSync(fixture, { recursive: true, force: true });
}
