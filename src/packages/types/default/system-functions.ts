export type SystemFunctions =
  | "validation"
  | "handler"
  | "onSuccess"
  | "onError";

export type FunctionReturnsConfig = {
  name: SystemFunctions;
  returns: string;
  dynamicArgs?: SystemFunctions[];
  staticArgs?: string;
  defaultArgs?: string;
};

export const functionConfig: FunctionReturnsConfig[] = [
  {
    name: "validation",
    returns: "unknown",
    staticArgs: "BotaRequest",
  },
  {
    name: "handler",
    returns: "unknown",
    dynamicArgs: ["validation"],
    defaultArgs: "unknown",
  },
  {
    name: "onSuccess",
    returns: "void",
    dynamicArgs: ["handler"],
    defaultArgs: "unknown",
  },
  {
    name: "onError",
    returns: "void",
    staticArgs: "Error",
  },
];
export const systemFunctions = new Set<string>(
  functionConfig.map((item) => item.name),
);
