# Bota CMS

Define CRUD behavior in one TypeScript configuration. Bota uses your Drizzle SQLite schema to infer request types, builds ArkType validators, and selects a handler for each table, method, role, and optional custom function.

Set a default once. Override only the behavior that changes.

```ts
{
  validation: defaultValidation,
  handler: defaultHandler,
  posts: {
    create: {
      guest: { handler: unauthorized },
      editor: { handler: defaultCreate },
    },
    delete: { handler: methodNotAllowed },
  },
}
```

Here an editor can create a post, a guest gets a 401 error when the create handler runs, and the delete handler throws a 405 error. Reads inherit the global handler.

[Quick start](#quick-start) · [Drizzle](#how-drizzle-fits-in) · [Overrides](#override-order) · [Custom functions](#custom-functions) · [Errors](#stopping-execution) · [Generation](#type-generation) · [Development](#development)

## Quick start

This example runs against the checkout containing the default functions feature. It creates a temporary in-memory database, inserts one post, and reads its title through a custom function. Run the following from the repository root with Bun installed.

```bash
bun install
bun run build
mkdir -p examples/quickstart
cd examples/quickstart
```

Create the following five files in that directory. The example uses the package's own `bota-cms` export. For a separate app, install the built package and its peers in the app. The tested versions are Drizzle ORM `1.0.0-rc.6`, ArkType `2.2.10`, `@libsql/client` `0.18.0` and TypeScript `5.9.3`.

### 1. Include generated declarations

**`tsconfig.json`**

```json
{
  "compilerOptions": {
    "strict": true,
    "target": "ESNext",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "skipLibCheck": true,
    "noEmit": true
  },
  "include": ["*.ts", ".bota/**/*.ts"]
}
```

### 2. Export the tables

**`schema.ts`**

```ts
import { int, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const posts = sqliteTable("blog_posts", {
  id: int().primaryKey({ autoIncrement: true }),
  title: text().notNull(),
  description: text(),
});
```

Use `posts` in Bota because that is the schema export key. Drizzle maps it to the SQL table `blog_posts`.

### 3. Configure defaults and exceptions

**`bota.config.ts`**

```ts
import { type } from "arktype";
import { drizzle } from "drizzle-orm/libsql";
import {
  defineBota, defineBotaFunctions, defineBotaTables,
  unauthorized, methodNotAllowed, type Method,
} from "bota-cms";
import * as schema from "./schema";

export const db = drizzle("file::memory:");
const methods = ["create", "read", "delete"] as const satisfies readonly Method[];
const tables = defineBotaTables(schema);
const { defaultHandler, defaultCreate, defaultValidation } =
  defineBotaFunctions(db, schema, methods);

export const bota = defineBota(
  {
    tables,
    methods,
    roles: ["guest", "editor"],
    defaultRole: "guest",
    functions: [
      { name: "getTitles", tables: ["posts"], methods: ["read"] },
      { name: "describe", tables: ["posts"] },
    ],
  },
  {
    validation: defaultValidation,
    handler: defaultHandler,
    onError(error) {
      console.error(error.message);
    },
    posts: {
      create: {
        validation: type({ title: "string > 0", "+": "reject" }),
        guest: { handler: unauthorized },
        editor: { handler: defaultCreate },
      },
      read: {
        getTitles: {
          handler() {
            return db.select({ title: schema.posts.title }).from(schema.posts);
          },
        },
      },
      describe: {
        handler() {
          return "Blog posts";
        },
      },
      delete: { handler: methodNotAllowed },
    },
  },
);
```

`getTitles` belongs to `posts.read`. Omitting `methods` puts `describe` directly on `posts`. The explicit editor override matters because `guest` is the default role.

### 4. Generate the registry and validation tree

**`generate.ts`**

```ts
import { generate } from "bota-cms";

await generate();
```

Run `bun generate.ts` from the directory containing `bota.config.ts`. Repeat after changing your schema, config, or handler signatures.

### 5. Resolve and execute

**`run.ts`**

```ts
import { bota, db } from "./bota.config";

await db.run(
  "CREATE TABLE blog_posts (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT)"
);

const request = {
  body: { title: "First post" },
  role: { role: "editor" },
} as const;

try {
  const create = bota.api({ table: "posts", method: "create", request });
  try {
    const values = create.validation(request).assert(request.body);
    await create.handler(values);
  } catch (error) {
    create.onError(error instanceof Error ? error : new Error(String(error)));
    throw error;
  }

  const readRequest = { body: {}, role: { role: "guest" } } as const;
  const titles = bota.api({
    table: "posts", method: "read", request: readRequest, customFunction: "getTitles",
  });
  titles.validation(readRequest).assert(readRequest.body);
  console.log(await titles.handler()); // [{ title: "First post" }]
} finally {
  db.$client.close();
}
```

```bash
bun generate.ts
bun run tsc --noEmit
bun run.ts
```

The SQL statement initializes the demo database. In a persistent application, manage tables with your normal migrations.

## How Drizzle fits in

```mermaid
flowchart TD
  S["Drizzle schema"] --> T["Select table export keys"]
  S --> V["Build ArkType schemas"]
  D["LibSQL database"] --> F["Create CRUD factories"]
  T --> C["Configure Bota"]
  V --> C
  F --> C
  C --> G["Generate TypeScript declarations"]
  C --> R["Resolve hooks at runtime"]
  R --> A["App validates and runs a handler"]
  A --> Q["Drizzle executes SQL"]
```

`defineBotaTables(schema)` returns a frozen array of SQLite table export keys with typed helpers. Each call returns a new selection. `include` and `exclude` accept an array or individual names.

```ts
const all = defineBotaTables(schema);
const hidden = all.exclude(["posts"]);
const restored = hidden.include("posts");
const onlyPosts = all.excludeAll().include(["posts"]);
type Selected = (typeof onlyPosts)[number]; // "posts"
```

- `include` adds an existing table back. It cannot introduce an arbitrary alias.
- New SQLite tables enter the default selection automatically. Use `excludeAll().include([...])` for a fixed allowlist. The empty selection keeps every schema table available for autocomplete in `include`.
- Selection limits `bota.api()`. Direct factories still have access to the schema passed to `defineBotaFunctions`.
- Drizzle owns foreign keys, joins and transactions. Bota does not traverse relations automatically. Put a join or a projection such as `getTitles` in a custom handler.

### CRUD factories

`defineBotaFunctions(db, schema, methods)` needs only `select`, `insert`, `update` and `delete` from the LibSQL database. The first call binds the table. The second creates a fresh query builder.

| Factory | Bound call | Drizzle equivalent | Default input |
| --- | --- | --- | --- |
| `defaultCreate("posts")` | `insert(values)` | `db.insert(schema.posts).values(values)` | Insert schema |
| `defaultRead("posts")` | `read()` | `db.select().from(schema.posts)` | Empty object |
| `defaultUpdate("posts")` | `update(values)` | `db.update(schema.posts).set(values)` | Update schema |
| `defaultDelete("posts")` | `remove()` | `db.delete(schema.posts)` | Empty object |

`defaultHandler("posts.create")` returns the same kind of bound function as `defaultCreate("posts")`. Inside the config, assign the factory itself and let Bota supply the endpoint. Explicit factories must match their method.

The following standalone example enables all four operations. Direct calls bypass Bota's role checks, overrides and validation.

```ts
import { eq } from "drizzle-orm";
import { defineBotaFunctions } from "bota-cms";
import { db } from "./bota.config";
import * as schema from "./schema";

const crud = defineBotaFunctions(db, schema, ["create", "read", "update", "delete"]);
const insert = crud.defaultCreate("posts");
const read = crud.defaultHandler("posts.read");
const update = crud.defaultUpdate("posts");
const remove = crud.defaultDelete("posts");

const [row] = await insert({ title: "Draft" }).returning();
if (!row) throw new Error("Insert returned no row");
const byId = eq(schema.posts.id, row.id);
await update({ title: "Published" }).where(byId);
const rows = await read().where(byId).limit(1);
await remove().where(byId);
```

**Always scope updates and deletes before awaiting the builder.** Without a filter they affect every row. Derive the role from a trusted server session and enforce ownership in your queries. The incoming body is untrusted.

## Override order

`defineBota(config, definitions)` returns `{ api, config }`. The returned `config` is the definitions object. Call `api({ table, method, request, customFunction? })` to resolve hooks. It checks the table, enabled method, role and optional custom function. Unknown or disabled routes throw during resolution.

**Each hook resolves independently.** A role can replace `handler` and still inherit `validation` from the method and `onError` from the root. Bota takes the first matching function for each hook. It never runs a chain of parent handlers.

```mermaid
flowchart TD
  A["Find one hook"] --> B{"Requested role defines it?"}
  B -->|Yes| G["Return the first match"]
  B -->|No| C{"Different default role defines it?"}
  C -->|Yes| G
  C -->|No| D{"Method defines it?"}
  D -->|Yes| G
  D -->|No| E{"Table defines it?"}
  E -->|Yes| G
  E -->|No| F{"Root defines it?"}
  F -->|Yes| G
  F -->|No| H["Missing handler throws. Other hooks are optional."]
```

For `posts.create` requested by an editor with `defaultRole: "guest"`, Bota checks these paths in order.

| Priority | Handler path | Quick-start result |
| --- | --- | --- |
| 1 | `posts.create.editor.handler` | `defaultCreate` wins |
| 2 | `posts.create.guest.handler` | `unauthorized` would win without the editor override |
| 3 | `posts.create.handler` | No method handler |
| 4 | `posts.handler` | No table handler |
| 5 | `handler` | Global `defaultHandler` |

The default role is a fallback for a missing hook on a **known** role. A missing or unrecognized request role does not become a guest.

### Lifecycle responsibilities

`BotaRequest` contains `body: unknown`, `role: { role: string, ... }` and optional `optional` data. The app decides when to invoke each returned hook.

| Hook | Caller passes | Behavior |
| --- | --- | --- |
| `validation` | Request | Returns an ArkType schema. Call `.assert(request.body)` to validate and throw on failure. |
| `handler` | Validated data, or no arguments for default read/delete | Returns a value, a promise or a Drizzle builder. |
| `onSuccess` | Awaited handler result | Optional success callback. |
| `onError` | An `Error` | Optional error callback. Your catch block decides whether to rethrow or map the error to a response. |

The runtime resolves hooks without calling your handler or automatically invoking either callback. Catch resolution failures around `api()` itself. If resolution fails, no hooks object is returned.

## Custom functions

Define a name and its scope in `functions`, then implement its hooks at the corresponding location in the second argument to `defineBota`.

| Declaration | Where to put the override |
| --- | --- |
| `{ name: "describe", tables: ["posts"] }` | `posts.describe` only |
| `{ name: "getTitles", tables: ["posts"], methods: ["read"] }` | `posts.read.getTitles` or `posts.read.editor.getTitles` |
| Same declaration with `roles: ["editor"]` | Only editors may request it. Other roles fail resolution. |

Omitting `methods` makes the function available across the table's enabled methods. An empty `methods: []` enables none. A custom function is never placed at the root. Keep custom names distinct from table, method, role and hook names.

```mermaid
flowchart TD
  A["Custom function requested"] --> B{"Allowed for this table, method and role?"}
  B -->|No| X["Reject the request"]
  B -->|Yes| C{"Methods specified?"}
  C -->|Yes| D["Check role, default role, then method custom hooks"]
  C -->|No| E["Check the table custom hook"]
  D --> F{"Matching hook found?"}
  E --> F
  F -->|Yes| G["Use custom hook"]
  F -->|No| H["Restart ordinary lookup at requested role"]
```

For `getTitles`, the custom handler selects only titles. Its missing validation hook falls back to the ordinary read validator. For `describe` the lookup starts at `posts.describe` regardless of the requested method. Supply an explicit handler if falling back to ordinary CRUD would be inappropriate.

## Stopping execution

To keep an endpoint visible but block the inherited behavior, assign an error handler. To disable a method everywhere, leave it out of `methods`.

```ts
import { defineError, forbidden, methodNotAllowed } from "bota-cms";

const suspended = defineError(new Error("Account suspended"));
const maintenance = defineError(() => new Error("Maintenance in progress"));

// Fragment of the definitions object
const overrides = {
  posts: {
    handler: suspended,
    create: { handler: methodNotAllowed },
    read: { guest: { handler: forbidden } },
    delete: { handler: maintenance },
  },
};
```

`defineError(error)` throws that exact instance. A factory such as `defineError(() => new Error(...))` creates a fresh error on each call. Both return an `ErrorHandler` with return type `never`.

```mermaid
flowchart TD
  A["Resolve handler"] --> B{"First match is an error handler?"}
  B -->|Yes| C["Return the error handler"]
  C --> D["Caller invokes it"]
  D --> E["Throw and stop"]
  E --> F["Caller catches or propagates"]
  B -->|No| G["Return ordinary handler"]
  G --> H["Caller can execute the operation"]
```

Finding an error handler stops lookup. Invoking it throws. Bota never retries the parent CRUD operation after a throw. A closer override can still win before lookup reaches a table-level denial. The default role can also supply a denial to other roles. Apply the same rules to custom functions when protecting an endpoint.

| Export | Status | `BotaError.code` |
| --- | ---: | --- |
| `badRequest` | 400 | `BAD_REQUEST` |
| `unauthorized` | 401 | `UNAUTHORIZED` |
| `forbidden` | 403 | `FORBIDDEN` |
| `notFound` | 404 | `NOT_FOUND` |
| `methodNotAllowed` | 405 | `METHOD_NOT_ALLOWED` |
| `conflict` | 409 | `CONFLICT` |
| `tooManyRequests` | 429 | `TOO_MANY_REQUESTS` |

Each preset creates a `BotaError` with `status`, `code` and `message`. Your server adapter can inspect `error instanceof BotaError` and decide what to send. The preset itself sends no HTTP response.

## Validation

Use `validation: defaultValidation` for automatic schemas. Bota caches the Drizzle insert and update validators per table and method. Read and delete validate an empty object with extra keys rejected. Define your own schema and handler for filters or other request data.

| Form | Example |
| --- | --- |
| Automatic factory | `validation: defaultValidation` |
| Direct ArkType schema | `validation: type({ title: "string > 0" })` |
| Schema callback | `validation(request) { return type({ title: "string" }); }` |
| Explicit schema lookup | `defaultValidation("posts", "create")` |
| Object definition | `defaultValidation({ title: "string" })` |
| Flat string literal | `defaultValidation('{title: "string", description?: "string"}')` |

Prefer object definitions for nested schemas. The flat text parser accepts bare or double-quoted keys and double-quoted field expressions. Keep the input literal for inference.

For `posts.create`, the database requires `title`. The auto-generated `id` is optional and the nullable `description` can be omitted. A validator may require a nonempty title, but its output must still provide the required string. With the generated registry loaded, TypeScript checks the output against the resolved handler contract. Regenerate and type-check after edits.

## Type generation

`generate()` uses ts-morph to inspect the local `bota.config.ts`. It reads the configuration and asks TypeScript for types without running the application's database setup.

1. Extract table names, methods, roles and custom scopes. Use literal config objects, literal roles and a literal `defaultRole`. Preserve method names with `as const`.
2. Build the allowed configuration paths. Resolve inherited hooks with the same fallback ordering used at runtime.
3. Identify default factories through `__botaKind` metadata. The type-only route map supplies the concrete input and result types, even if a factory is renamed locally.
4. Recompute contextual types until they stabilize, then write the two files below.

| Output | Purpose |
| --- | --- |
| `.bota/bota.config.generated.d.ts` | Augments `BotaRegistry` for editor completion, handler arguments and awaited success results. |
| `.bota/bota.validation.generated.ts` | Exports `validationTree` with resolved validators, for example `validationTree.posts.create.editor` and `validationTree.posts.read.getTitles.guest`. |

Keep generated files out of manual edits. Use a separate schema module with named table exports so the generated validators can import the original tables. Keep custom schema expressions self-contained. A request-dependent callback or a reference to a local variable may not be reproducible in a standalone generated module.

### Troubleshooting

- **Missing IntelliSense** — Run generation in the directory containing the config. Confirm the consumer's TypeScript project includes `.bota/**/*.ts`.
- **Validator mismatch** — Check the schema export key and the handler selected for that role. When possible, the generator derives a fallback schema from an explicitly typed handler and warns about the mismatch. Fix the configured validator as well. Generation does not replace the runtime callback.
- **Incompatible Drizzle types** — Check that the library and app resolve the same Drizzle installation, especially with linked packages.
- **Unexpected denial** — Check the default role before the method and table. Inspect the resolved handler before calling it.

## Development

Run from the repository root.

```bash
bun run typecheck
bun run build
bun run test:defaults
bun run test:inference
```

The defaults suite builds the package, generates a consumer registry, checks expected TypeScript failures, and runs in-memory CRUD and error-handler tests. The inference suite deliberately exercises invalid validators and prints mismatch warnings.

| Implementation | Responsibility |
| --- | --- |
| [Core](src/packages/core/index.ts) and [fallback paths](src/packages/core/fallback.ts) | Resolve and bind lifecycle hooks |
| [SQLite adapter](src/packages/default-functions/drizzle/sqlite-core/define-default.ts) and [table selection](src/packages/default-functions/drizzle/sqlite-core/tables.ts) | Build typed CRUD and validation factories |
| [Error handlers](src/packages/core/errors.ts) | Define custom and predefined failures |
| [Generator](src/packages/types/index.ts) and [inference](src/packages/types/tree/visit.ts) | Build the registry and validation tree |
| [Integration fixture](tests/defaults/bota.config.ts) and [runtime tests](tests/defaults/run.ts) | Exercise the public API and overrides |

## License

MIT.
