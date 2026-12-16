import { HttpStatus } from "./http-status";
export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code?: string,
    public readonly payload?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export function gameError(statusCode: number, code: string, message: string): HttpError {
  return new HttpError(statusCode, message, code);
}

export function notFound(entity = "Resource"): HttpError {
  return entity === "Game"
    ? gameError(HttpStatus.NOT_FOUND, "game_not_found", "Game not found")
    : new HttpError(HttpStatus.NOT_FOUND, `${entity} not found`);
}

export function badRequest(message: string): HttpError {
  return new HttpError(HttpStatus.BAD_REQUEST, message);
}
