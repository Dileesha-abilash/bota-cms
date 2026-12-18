import type { Node } from "ts-morph";

function display(node: Node | undefined) {
  if (!node) throw Error("Object Not Available");
  console.log(`${node.getKindName()} : ${node.getText()}`);
}
