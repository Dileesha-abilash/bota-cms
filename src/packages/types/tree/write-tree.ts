import type { CodeBlockWriter } from "ts-morph";
import type { TypeTree } from "./type-tree";

export function writeTypeTree(writer: CodeBlockWriter, tree: TypeTree) {
  writer.block(() => {
    for (const [key, value] of Object.entries(tree)) {
      writer.write(`${JSON.stringify(key)}?: `);

      if (typeof value === "string") {
        writer.write(value);
      } else {
        writeTypeTree(writer, value);
      }

      writer.writeLine(";");
    }
  });
}