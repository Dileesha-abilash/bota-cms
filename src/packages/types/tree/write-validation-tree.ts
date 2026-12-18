import type { CodeBlockWriter } from "ts-morph";
import type { ValidationTree } from "./extract-validation-tree";

export function writeValidationTree(
  writer: CodeBlockWriter,
  tree: ValidationTree,
) {
  writer.block(() => {
    for (const [key, value] of Object.entries(tree)) {
      writer.write(`${JSON.stringify(key)}: `);

      if (value === undefined) {
        writer.write("undefined");
      } else if (typeof value === "string") {
        writer.write(value);
      } else {
        writeValidationTree(writer, value);
      }

      writer.write(",").newLine();
    }
  });
}