import type { CodeBlockWriter } from "ts-morph";
import type { TypeTree } from "./type-tree";
import { writeTypeTree } from "./write-tree";

export function createProperties(name: string, value: string | TypeTree) {
  return {
    name: JSON.stringify(name),

    hasQuestionToken: true,

    type:
      typeof value === "string"
        ? value
        : (writer: CodeBlockWriter) => {
            writeTypeTree(writer, value);
          },
  };
}

