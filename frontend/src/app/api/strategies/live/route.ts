import { discoverStrategies } from "../../../../lib/server/live-strategies";
import { reply, failure, ServiceError } from "../../../../lib/server/response";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const id = crypto.randomUUID(),
    raw = new URL(request.url).searchParams.get("limit") ?? "20";
  if (!/^(?:[1-9]|1[0-9]|20)$/.test(raw))
    return failure(
      id,
      new ServiceError(
        "ERR_INVALID_INPUT",
        "limit must be an integer from 1 to 20",
      ),
    );
  try {
    return reply(id, await discoverStrategies(Number(raw)));
  } catch (e) {
    return failure(
      id,
      e instanceof ServiceError
        ? e
        : new ServiceError(
            "ERR_RPC_UNAVAILABLE",
            "Live strategy reads are unavailable",
          ),
    );
  }
}
