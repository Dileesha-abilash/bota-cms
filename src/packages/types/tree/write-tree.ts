import type { CodeBlockWriter } from "ts-morph";
import type { TypeTree } from "./type-tree";
import { systemFunctions } from "../default/system-functions";

export function writeTypeTree(writer: CodeBlockWriter, tree: TypeTree) {
  writer.block(() => {
    for (const [key, value] of Object.entries(tree)) {
      const optional = systemFunctions.has(key) ? "?" : "";

      writer.write(`${JSON.stringify(key)}${optional}: `);

      if (typeof value === "string") {
        writer.write(value);
      } else {
        writeTypeTree(writer, value);
      }

      writer.writeLine(";");
    }
  });
}
