import type {
  FunctionNodes,
  Methods,
  ExcludedReserved,
  RoleFunctionNodes,
} from "./types";

export type Config<
  Roles extends readonly string[],
  Tables extends readonly string[],
  Functions extends readonly string[],
> = {
  roles: ExcludedReserved<Roles>;
  tableNames: ExcludedReserved<Tables>;
  functionNames: ExcludedReserved<Functions>;
} & {
  [table in ExcludedReserved<Tables[number]>]?: FunctionNodes<Functions> & {
    [method in Methods]?: FunctionNodes<Functions> & {
      // Role Lvl
      [role in Roles[number]]?: RoleFunctionNodes<Functions>; // was FunctionNodes<Functions>
    } &
      // Method Lvl
      FunctionNodes<Functions>;
  } &
    //Table Lvl
    FunctionNodes<Functions>;
} &
  //global Lvl
  FunctionNodes<Functions>;



  