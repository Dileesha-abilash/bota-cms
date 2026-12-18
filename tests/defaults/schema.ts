import { sqliteTable, integer, text } from "drizzle-orm/sqlite-core";
export const post = sqliteTable("posts", { id: integer().primaryKey(), title: text().notNull() });
export const channel = sqliteTable("channels", {
  id: integer().primaryKey(),
  name: text().notNull(),
});
export const internal = sqliteTable("internal", { id: integer().primaryKey() });
export const unrelated = 1;
