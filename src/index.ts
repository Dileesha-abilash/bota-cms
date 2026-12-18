
// Public functions
export { defineBota } from "./packages/core";
export type { BotaRegistry, BotaRequest } from "./packages/core";
export { defineBotaFunctions } from './packages/default-functions/drizzle/sqlite-core/define-default'

// Public types
export {
    generate
} from "./packages/types";

export type {
    Method
} from './packages/core/types/Method'
export { defineBotaTables, type TableSelection } from "./packages/default-functions/drizzle/sqlite-core/tables";
export {
  defineError,
  type ErrorHandler,
  BotaError,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  methodNotAllowed,
  conflict,
  tooManyRequests,
} from "./packages/core/errors";
