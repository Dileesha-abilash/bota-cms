import assert from "node:assert/strict";
import { type } from "arktype";
import { eq } from "drizzle-orm";
import { defineBota, defineBotaTables, defineBotaFunctions, type BotaRegistry } from "bota-cms";
import * as schema from "./schema";
import {
  BotaError,
  defineError,
  methodNotAllowed,
  forbidden,
  badRequest,
  unauthorized,
  notFound,
  conflict,
  tooManyRequests,
} from "bota-cms";
import { denied, bota, db, defaults, tables } from "./bota.config";
import { validationTree } from "./.bota/bota.validation.generated";

const all = defineBotaTables(schema);
const empty = all.exclude(["internal", "channel"]).include("channel").excludeAll();
const onlyPost = empty.include(["post"]);
assert.deepEqual([...empty], []);
assert(Object.isFrozen(empty));
assert.deepEqual([...empty.excludeAll()], []);
assert.deepEqual([...onlyPost], ["post"]);
assert.deepEqual([...onlyPost.include("channel").exclude("post")], ["channel"]);
assert(all.includes("internal"));
assert.deepEqual([...tables], ["post", "channel"]);
const request = { body: { title: "Hello" }, role: { role: "guest" } } as const;
const direct = bota.api({ table: "channel", method: "create", request });
const nameSchema = direct.validation(request);
assert.equal(nameSchema, bota.config.channel.create.validation);
assert(nameSchema({ name: "" }) instanceof type.errors);
assert(validationTree.channel.create.student({ name: "" }) instanceof type.errors);
assert.equal(nameSchema.assert({ name: "Bota" }).name, "Bota");
const guest = bota.api({ table: "post", method: "create", request });
const check = guest.validation(request);
assert(check({ title: 4 }) instanceof type.errors);
assert(validationTree.post.create.student({ title: 4 }) instanceof type.errors);
assert(validationTree.channel.create.guest({ title: "no" }) instanceof type.errors);
assert(!("internal" in validationTree));
const readonly = defineBotaFunctions(db, schema, ["read"]);
const scopeConfig = {
  tables,
  methods: ["read", "create"],
  roles: ["guest"],
  defaultRole: "guest",
  functions: [
    { name: "getNames", tables: ["channel"], methods: ["read"] },
    { name: "summary", tables: ["channel"] },
  ],
} as const;
if (false) {
  type Validation = NonNullable<
    NonNullable<NonNullable<BotaRegistry["channel"]>["create"]>["validation"]
  >;
  const valid: Validation = type({ name: "string" });
  const callback: Validation = (req) => {
    req.role.role.toUpperCase();
    return type({ name: "string" });
  };
  // @ts-expect-error name is required by the inherited create handler
  const missing: Validation = type({ id: "number" });
  // @ts-expect-error name must be a string
  const wrong: Validation = type({ name: "number" });
  // @ts-expect-error the callback must produce the same fields
  const wrongCallback: Validation = () => type({ name: "number" });
  const none: readonly never[] = empty;
  const selected: (typeof onlyPost)[number] = "post";
  // @ts-expect-error a previously selected table is no longer active
  const excluded: (typeof onlyPost)[number] = "channel";
  // @ts-expect-error non-table exports remain invalid after resetting
  empty.include(["unrelated"]);
  const registry = {} as BotaRegistry;
  registry.channel?.read?.getNames;
  registry.channel?.read?.student?.getNames;
  registry.channel?.summary;
  // @ts-expect-error no global custom functions
  registry.getNames;
  // @ts-expect-error table-only functions stay inside the table
  registry.summary;
  // @ts-expect-error method-scoped functions cannot appear on the table
  registry.channel?.getNames;
  // @ts-expect-error no other read endpoints
  registry.post?.read?.getNames;
  // @ts-expect-error no other method
  registry.channel?.create?.getNames;
  // @ts-expect-error table-only functions are not repeated on methods
  registry.channel?.read?.summary;
  // @ts-expect-error invalid custom function for this method
  bota.api({ table: "channel", method: "create", request, customFunction: "getNames" });
  // @ts-expect-error invalid custom function for this table
  bota.api({ table: "post", method: "read", request, customFunction: "getNames" });
  // @ts-expect-error reject extra root property even alongside a valid handler
  defineBota(scopeConfig, { handler: defaults.defaultHandler, getNames: {} });
  // @ts-expect-error reject misplaced property even next to a valid method
  defineBota(scopeConfig, { channel: { read: {}, getNames: {} } });
  // @ts-expect-error not a table
  tables.include("unrelated");
  // @ts-expect-error typo
  tables.exclude(["post", "bad"]);
  // @ts-expect-error excluded table
  bota.api({ table: "internal", method: "read", request });
  // @ts-expect-error disabled method
  readonly.defaultCreate("post");
  // @ts-expect-error missing title
  guest.handler({ name: "x" });
  // @ts-expect-error incorrect validation output
  const bad: typeof check.infer = { title: 42 };
}
await db.run("create table channels (id integer primary key, name text not null)");
const [created] = await direct.handler(nameSchema.assert({ name: "Bota" })).returning();
assert.equal(created?.name, "Bota");
await db.run("create table posts (id integer primary key, title text not null)");
await guest.handler(check.assert(request.body));
const student = bota.api({
  table: "post",
  method: "create",
  request: { ...request, role: { role: "student" } },
});
assert.equal(student.handler(request.body), "HELLO");
const custom = bota.api({ table: "channel", method: "read", request, customFunction: "getNames" });
assert.deepEqual(custom.handler(), ["custom"]);
const read = bota.api({ table: "post", method: "read", request }).handler;
assert.equal((await read())[0]?.title, "Hello");
const update = bota.api({ table: "post", method: "update", request });
await update
  .handler(update.validation(request).assert({ title: "Updated" }))
  .where(eq(schema.post.id, 1));
assert.equal((await read())[0]?.title, "Updated");
await bota.api({ table: "post", method: "delete", request }).handler().where(eq(schema.post.id, 1));
assert.equal((await read()).length, 0);
assert.throws(() => Reflect.apply(readonly.defaultCreate, null, ["post"]));
assert.throws(() =>
  Reflect.apply(bota.api, null, [{ table: "internal", method: "read", request }]),
);
// A table-level denial stops the global CRUD handler, but a closer override wins.
const blocked = bota.api({ table: "channel", method: "update", request });
assert.throws(
  () => blocked.handler({ name: "changed" }),
  (error) => error === denied,
);
const disabled = bota.api({ table: "channel", method: "delete", request });
assert.equal(disabled.handler, methodNotAllowed);
assert.throws(() => disabled.handler(), {
  name: "BotaError",
  status: 405,
  code: "METHOD_NOT_ALLOWED",
});
const restricted = bota.api({
  table: "channel",
  method: "create",
  request: { ...request, role: { role: "student" } },
});
assert.throws(() => restricted.handler({ name: "secret" }), { status: 403 });
assert.deepEqual(await bota.api({ table: "channel", method: "read", request }).handler(), [
  { id: 1, name: "Bota" },
]);
for (const [fail, status] of [
  [badRequest, 400],
  [unauthorized, 401],
  [forbidden, 403],
  [notFound, 404],
  [methodNotAllowed, 405],
  [conflict, 409],
  [tooManyRequests, 429],
] as const) {
  assert.throws(fail, (error) => error instanceof BotaError && error.status === status);
}
let calls = 0;
const lazy = defineError(() => new Error(String(++calls)));
assert.equal(calls, 0);
assert.throws(lazy, { message: "1" });
assert.throws(lazy, { message: "2" });
if (false) {
  // @ts-expect-error defineError requires an Error or an Error factory
  defineError("Unauthorized");
  const impossible: never = disabled.handler();
  // An existing generated factory slot should accept a denial immediately.
  const replaceFactory: BotaRegistry = {post: {create: {handler: methodNotAllowed}}};
}
db.$client.close();

const manual = defaults.defaultValidation('{name:"string", age:"number"}');
assert(manual({ name: "A", age: "bad" }) instanceof type.errors);
assert(defaults.defaultValidation({ age: "number" })({ age: 1 }) instanceof type.errors === false);

assert.throws(() => Reflect.apply(tables.include, null, ["unrelated"]));
assert.throws(() =>
  Reflect.apply(bota.api, null, [
    { table: "post", method: "read", request, customFunction: "getNames" },
  ]),
);
const fallback = bota.api({
  table: "channel",
  method: "read",
  request: { ...request, role: { role: "student" } },
  customFunction: "getNames",
});
assert.deepEqual(fallback.handler(), ["custom"]);
for (const method of ["create", "read"] as const) {
  const summary = bota.api({ table: "channel", method, request, customFunction: "summary" });
  assert.equal(summary.handler(), "table");
}
assert(validationTree.channel.create.summary.guest({ name: 12 }) instanceof type.errors);
assert(!("getNames" in validationTree.post.read));
assert(!("getNames" in validationTree.channel.create));
console.log("Default functions passed");
