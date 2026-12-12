import { Project } from "ts-morph";
import path from "node:path";
import { cwd } from "node:process";

export function initSource(configPath: string = "bota.config.ts") {
  const project = new Project({
    compilerOptions: {
      strict: true,
    },
  });

  return project.addSourceFileAtPath(path.join(cwd(), configPath));
}
