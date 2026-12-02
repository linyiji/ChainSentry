import {
  errorStatus,
  type ApiResponse,
  type ErrorCode,
} from "../api-contracts";
export class ServiceError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
    public retryAfterSec?: number,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}
export function reply<T>(id: string, data: T, status = 200) {
  return encode(
    {
      ok: true,
      data,
      error: null,
      meta: { requestId: id, timestamp: new Date().toISOString() },
    } satisfies ApiResponse<T>,
    status,
  );
}
function encode(value: unknown, status: number, after?: number) {
  return new Response(
    JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
    {
      status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        ...(after ? { "Retry-After": String(after) } : {}),
      },
    },
  );
}
export function failure(id: string, error: unknown) {
  const e =
    error instanceof ServiceError
      ? error
      : new ServiceError(
          "ERR_RPC_UNAVAILABLE",
          "Service temporarily unavailable",
        );
  return encode(
    {
      ok: false,
      data: null,
      error: {
        code: e.code,
        message: e.message,
        retryable: e.retryAfterSec !== undefined || errorStatus[e.code] === 503,
        retryAfterSec: e.retryAfterSec,
        details: e.details,
      },
      meta: { requestId: id, timestamp: new Date().toISOString() },
    } satisfies ApiResponse<never>,
    errorStatus[e.code],
    e.retryAfterSec,
  );
}
export type AuditFields = {
  policyVersion?: number;
  strategyId?: string;
  baseTxHash?: string;
  lasnaTxHash?: string;
  operator?: string;
  nonce?: number;
  status?: string;
};
export async function audited(
  route: string,
  work: (id: string, audit: AuditFields) => Promise<Response>,
) {
  const requestId = crypto.randomUUID(),
    start = Date.now(),
    audit: AuditFields = {};
  let response: Response;
  try {
    response = await work(requestId, audit);
  } catch (e) {
    response = failure(requestId, e);
  }
  const envelope = await response.clone().json();
  console.info(
    JSON.stringify({
      ts: new Date().toISOString(),
      route,
      requestId,
      level: response.ok ? "info" : "warn",
      policyVersion: null,
      strategyId: null,
      baseTxHash: null,
      lasnaTxHash: null,
      operator: null,
      nonce: null,
      ...audit,
      status: audit.status ?? (response.ok ? "SUBMITTED" : "REJECTED"),
      latencyMs: Date.now() - start,
      errorCode: envelope.error?.code ?? null,
    }),
  );
  return response;
}
