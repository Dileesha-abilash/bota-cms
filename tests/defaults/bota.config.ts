import { type } from "arktype";
import {
  defineError,
  methodNotAllowed,
  forbidden,
  defineBota,
  defineBotaTables,
  defineBotaFunctions,
} from "bota-cms";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "./schema";
export const db = drizzle("file::memory:");
export const tables = defineBotaTables(schema).exclude(["internal", "channel"]).include("channel");
const methods = ["create", "read", "update", "delete"] as const;
export const defaults = defineBotaFunctions(db, schema, methods);
const { defaultCreate: insert, defaultHandler, defaultValidation } = defaults;
export const denied = new Error("Unauth");
const Unauth = defineError(denied);
export const bota = defineBota(
  {
    tables,
    methods,
    roles: ["student", "guest"],
    defaultRole: "guest",
    functions: [
      { name: "getNames", tables: ["channel"], methods: ["read"] },
      { name: "summary", tables: ["channel"] },
    ],
  },
  {
    validation: defaultValidation,
    handler: defaultHandler,
    onError(error) {
      return error.message;
    },
    post: {
      create: {
        handler: insert,
        student: {
          handler(body) {
            return body.title.toUpperCase();
          },
          onSuccess(result) {
            result.toLowerCase();
          },
        },
      },
    },
    channel: {
      handler: Unauth,
      delete: { handler: methodNotAllowed },
      create: {
        handler: insert,
        student: { handler: forbidden },
        validation: type({ name: "string > 0" }),
      },
      summary: {
        handler() {
          return "table";
        },
      },
      read: {
        handler: defaultHandler,
        onSuccess(rows) {
          rows.map((row) => row.name);
        },
        guest: {
          getNames: {
            handler() {
              return ["custom"];
            },
          },
        },
      },
    },
  },
);
