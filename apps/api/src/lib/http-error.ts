export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export function notFound(entity = "Resource"): HttpError {
  return new HttpError(404, `${entity} not found`);
}

export function badRequest(message: string): HttpError {
  return new HttpError(400, message);
}
