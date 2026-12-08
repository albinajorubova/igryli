import { apiErrorSchema, staleCellResponseSchema, validationErrorSchema, type ErrorCode, type RoomSnapshot } from "@sudoku/shared";

type Parser<T> = { parse(value: unknown): T };
type RequestOptions = { body?: unknown; credential?: string };

export class ApiRequestError extends Error {
  constructor(readonly status: number, readonly code: ErrorCode | null, readonly snapshot?: RoomSnapshot) {
    super(code ?? `HTTP ${status}`);
    this.name = "ApiRequestError";
  }
}

export class InvalidApiResponseError extends Error {
  constructor() {
    super("Invalid API response");
    this.name = "InvalidApiResponseError";
  }
}

/** Validates every successful response before application state can use it. */
export function createHttpClient(baseUrl: string, fetcher: typeof fetch = fetch) {
  const origin = new URL(baseUrl);
  if (origin.protocol !== "http:" && origin.protocol !== "https:") {
    throw new Error("API URL must use HTTP or HTTPS");
  }

  async function request<T>(method: string, path: string, schema: Parser<T>, options: RequestOptions = {}): Promise<T> {
    const headers: Record<string, string> = {};
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    if (options.credential) headers.Authorization = `Bearer ${options.credential}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetcher(new URL(path, origin).toString(), {
        method,
        headers,
        signal: controller.signal,
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      });
      let data: unknown;
      try {
        data = response.status === 204 ? undefined : await response.json();
      } catch {
        throw new InvalidApiResponseError();
      }
      if (!response.ok) {
        const stale = staleCellResponseSchema.safeParse(data);
        if (stale.success) throw new ApiRequestError(response.status, "stale_cell", stale.data.snapshot);
        const validation = validationErrorSchema.safeParse(data);
        if (validation.success) throw new ApiRequestError(response.status, "validation_error");
        const error = apiErrorSchema.safeParse(data);
        throw new ApiRequestError(response.status, error.success ? error.data.error : null);
      }
      try {
        return schema.parse(data);
      } catch {
        throw new InvalidApiResponseError();
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  return { request, origin };
}
