import { type as ark } from "arktype";
type Space = " " | "\t" | "\n" | "\r";
type Trim<S extends string> = S extends `${Space}${infer Rest}`
  ? Trim<Rest>
  : S extends `${infer Rest}${Space}`
    ? Trim<Rest>
    : S;

type FieldName<S extends string> = S extends `"${infer Key}"` ? Key : S;

// Parse flat object literals at compile time. ArkType checks each field expression.
type Fields<S extends string, Acc = {}> =
  Trim<S> extends ""
    ? Acc
    : S extends `${infer Key}:${infer Tail}`
      ? Trim<Tail> extends `"${infer Value}"${infer Rest}`
        ? FieldName<Trim<Key>> extends infer K extends string
          ? K extends "" | "__proto__" | keyof Acc
            ? never
            : Trim<Rest> extends `,${infer More}`
              ? Fields<More, Acc & Record<K, Value>>
              : Trim<Rest> extends ""
                ? Acc & Record<K, Value>
                : never
          : never
        : never
      : never;

export type SchemaFromText<S extends string> =
  Trim<S> extends `{${infer Body}}` ? Fields<Body> : never;

export type ValidText<S extends string, D = SchemaFromText<S>> = [D] extends [never]
  ? never
  : [D] extends [ark.validate<D>]
    ? S
    : never;

// Accept bare or double-quoted field names without evaluating JavaScript.
export function parseSchemaText(text: string): Record<string, string> {
  const body = text.trim().slice(1, -1).trim();
  const fields: Record<string, string> = {};
  const field = /\s*(?:"([\w$]+\??)"|([\w$]+\??))\s*:\s*"([^"\\]+)"\s*(?:,|$)/y;
  while (field.lastIndex < body.length) {
    const offset = field.lastIndex;
    const match = field.exec(body);
    if (!match) throw new SyntaxError(`Invalid schema field at position ${offset}`);
    const key = (match[1] ?? match[2])!;
    if (key === "__proto__" || Object.hasOwn(fields, key)) {
      throw new SyntaxError(`Invalid or duplicate field: ${key}`);
    }
    fields[key] = match[3]!;
  }
  return fields;
}
