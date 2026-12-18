import { Project, ts } from "ts-morph";
import path from "node:path";
import { cwd } from "node:process";

export function initSource(configPath: string = "bota.config.ts") {
  const tsConfigFilePath = path.join(cwd(), "tsconfig.json");
  const project = ts.sys.fileExists(tsConfigFilePath)
    ? new Project({ tsConfigFilePath, compilerOptions: { strict: true } })
    : new Project({
        compilerOptions: {
          strict: true,
          target: ts.ScriptTarget.ESNext,
          module: ts.ModuleKind.ESNext,
          moduleResolution: ts.ModuleResolutionKind.Bundler,
        },
      });

  return project.addSourceFileAtPath(path.join(cwd(), configPath));
}
