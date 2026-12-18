import assert from "node:assert/strict";
import { type } from "arktype";
import { eq } from "drizzle-orm";
import { defineBotaFunctions } from "bota-cms";
import * as schema from "./schema";
import { bota, db, defaults, tables } from "./bota.config";
import { validationTree } from "./.bota/bota.validation.generated";

assert.deepEqual([...tables], ["post", "channel"]);
const request = { body: { title: "Hello" }, role: { role: "guest" } } as const;
const guest = bota.api({ table: "post", method: "create", request });
const check = guest.validation(request);
assert(check({ title: 4 }) instanceof type.errors);
assert(validationTree.post.create.student({ title: 4 }) instanceof type.errors);
assert(validationTree.channel.create.guest({ title: "no" }) instanceof type.errors);
assert(!("internal" in validationTree));
const readonly = defineBotaFunctions(db, schema, ["read"]);
if (false) {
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
console.log("Default functions passed");
