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
    ? gameError(404, "game_not_found", "Game not found")
    : new HttpError(404, `${entity} not found`);
}

export function badRequest(message: string): HttpError {
  return new HttpError(400, message);
}
