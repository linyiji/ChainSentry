import type { ApiResponse, CoreApi, ApiError } from "./api-contracts";
export class ApiRequestError extends Error {
  constructor(public error: ApiError) {
    super(
      error.message +
        (error.retryAfterSec ? " (" + error.retryAfterSec + "s)" : ""),
    );
  }
}
export async function readEnvelope<T>(response: Response): Promise<T> {
  const value: ApiResponse<T> = await response.json();
  if (!value.ok) throw new ApiRequestError(value.error);
  return value.data;
}
export async function callApi<
  P extends Exclude<keyof CoreApi, "/api/strategy/[id]/status">,
>(
  url: P,
  data: CoreApi[P]["request"],
  signal?: AbortSignal,
): Promise<CoreApi[P]["response"]> {
  const response = await fetch(url, {
    method: data === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json" },
    body:
      data === undefined
        ? undefined
        : JSON.stringify(data, (_, v) =>
            typeof v === "bigint" ? String(v) : v,
          ),
    cache: "no-store",
    signal,
  });
  return readEnvelope<CoreApi[P]["response"]>(response);
}
