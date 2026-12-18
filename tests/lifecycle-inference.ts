import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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
  await assert.rejects(generate(), /but handler requires string/);
  assert.equal(readFileSync(generatedPath, "utf8"), initial);

  setup('validation() { return type("string"); }, handler: fun, onSuccess(n) { n.toFixed(); }');
  await generate();
  check();
  setup('validation() { return type({name:"string", age:"number"}); }, handler(args: {name: string}) { return args.name; }');
  await generate();
  check();
  setup('validation() { return type({name:"number"}); }, handler(args: {name: string}) {}');
  await assert.rejects(generate(), /but handler requires/);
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
