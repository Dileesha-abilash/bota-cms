/** A terminal handler accepts any input and never returns a successful result. */
export type ErrorHandler = (input?: unknown) => never;

/**
 * Throw the supplied error when the resolved hook runs. Pass a factory for a
 * fresh error and stack on each call. Resolution itself has no side effects.
 */
export function defineError<E extends Error>(error: E | (() => E)): ErrorHandler {
  return () => {
    throw typeof error === "function" ? error() : error;
  };
}

/** HTTP metadata for adapters. Throwing this error does not send a response. */
export class BotaError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "BotaError";
  }
}

function preset(status: number, code: string, message: string) {
  return defineError(() => new BotaError(status, code, message));
}

export const badRequest = preset(400, "BAD_REQUEST", "Bad request");
export const unauthorized = preset(401, "UNAUTHORIZED", "Unauthorized");
export const forbidden = preset(403, "FORBIDDEN", "Forbidden");
export const notFound = preset(404, "NOT_FOUND", "Not found");
export const methodNotAllowed = preset(405, "METHOD_NOT_ALLOWED", "Method not allowed");
export const conflict = preset(409, "CONFLICT", "Conflict");
export const tooManyRequests = preset(429, "TOO_MANY_REQUESTS", "Too many requests");
