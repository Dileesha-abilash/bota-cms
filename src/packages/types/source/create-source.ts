import { Project } from "ts-morph";
import path from "node:path";

export function createSource(
  generatedTypePath: string = ".bota/bota.config.generated.d.ts",
) {
  const generatedFilePath = path.join(process.cwd(), generatedTypePath);

  return new Project().createSourceFile(generatedFilePath, "", {
    overwrite: true,
  });
}
